import { useCallback, useEffect, useMemo, useState } from 'react'
import { useRegisterSW } from 'virtual:pwa-register/react'
import { Engine, type EngineState } from '../engine/engine.ts'
import type { LatLon } from '../engine/geo.ts'
import {
  fetchOsm, findDecisionPoints, findTrafficLights, lightsFromGeoJson, type LightsGeoJson, pointsFromGeoJson, type PointsGeoJson,
} from '../engine/osm.ts'
import { DEFAULT_SETTINGS, type MapMode, type Settings } from '../engine/settings.ts'
import { checkpointsFromGeoJson, testCheckpoints, visitedBy, type CheckpointGeoJson } from '../engine/study.ts'
import type { CheckpointSet, DecisionPoint, MapStyle, SessionInfo, StudyInfo, WalkLog } from '../engine/types.ts'
import { Live } from '../log/live.ts'
import { listSessions, Recorder } from '../log/store.ts'
import { Replay } from '../replay/replay.ts'
import { requestCompass } from '../sensors/compass.ts'
import type { GpsProblem } from '../sensors/gps.ts'
import { GROUP_MODE } from '../study-config.ts'
import { Icon } from './icons.tsx'
import { MapView } from './MapView.tsx'
import { MAP_STYLES, NewWalkPage } from './NewWalkPage.tsx'
import { clock, Confirm, LocationHelp, type Question, useCovered, useNow } from './parts.tsx'
import { HybridPage, ToolsPage, TRIGGERS } from './SettingsPages.tsx'
import type { useTheme } from './theme.ts'
import { useSensors } from './useSensors.ts'
import { WalksPage } from './WalksPage.tsx'

interface PointSet {
  source: string
  points: DecisionPoint[]
  /** Missing in sets stored on the phone by older versions. */
  lights?: LatLon[]
}

const NO_POINTS: PointSet = { source: 'None', points: [] }
const ZOOM = 17
const INFO_MS = 4000
/** Recordings shorter than this can be thrown away when stopping. */
const DISCARD_MS = 60_000
const MODES: [MapMode, string][] = [
  ['north', 'North-up'],
  ['heading', 'Heading-up'],
  ['hybrid', 'Hybrid'],
]
const GPS_TEXT: Record<Exclude<GpsProblem, 'blocked'>, string> = {
  unsupported: 'This device has no location service.',
  waiting: 'No location yet. Go outdoors and wait a moment.',
}

function load<T>(key: string): T | null {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null') as T | null
  } catch {
    return null
  }
}

async function fetchData<T>(file: string): Promise<T> {
  const res = await fetch(`${import.meta.env.BASE_URL}data/${file}`)
  if (!res.ok) throw new Error(`${file} could not be loaded.`)
  return (await res.json()) as T
}

async function studyAreaPoints(): Promise<PointSet> {
  const [junctions, lights] = await Promise.all([
    fetchData<PointsGeoJson>('decision_points.geojson'),
    fetchData<LightsGeoJson>('traffic_lights.geojson'),
  ])
  const points = pointsFromGeoJson(junctions)
  return { source: `Study area, ${points.length}`, points, lights: lightsFromGeoJson(lights) }
}

const isStudyArea = (set: PointSet) => set.source.startsWith('Study area')

function newSession(settings: Settings, set: PointSet, mapStyle: MapStyle, study?: StudyInfo): SessionInfo {
  return {
    id: crypto.randomUUID(),
    startedAt: Date.now(),
    endedAt: null,
    appVersion: __APP_VERSION__,
    userAgent: navigator.userAgent,
    screen: `${screen.width}x${screen.height}@${devicePixelRatio}`,
    settings,
    points: set.points,
    pointsSource: set.source,
    ...(set.lights && { lights: set.lights }),
    mapStyle,
    ...(study && { study }),
  }
}

type PageName = 'new' | 'walks' | 'hybrid' | 'tools'

interface Props {
  showWalks: boolean
  error?: string | undefined
  look: ReturnType<typeof useTheme>
  onHandOver: (recorder: Recorder) => void
}

export function ResearcherView({ showWalks, error, look, onHandOver }: Props) {
  const [settings, setSettings] = useState<Settings>(() => ({ ...DEFAULT_SETTINGS, ...load<Settings>('settings') }))
  const [pointSet, setPointSet] = useState<PointSet>(() => load<PointSet>('points') ?? NO_POINTS)
  const [studyPlaces, setStudyPlaces] = useState<CheckpointSet | null>(null)
  const [testPlaces, setTestPlaces] = useState<CheckpointSet | null>(() => load<CheckpointSet>('testPlaces'))
  const [mapStyle, setMapStyle] = useState<MapStyle>('minimal')
  const [page, setPage] = useState<PageName | null>(showWalks ? 'walks' : null)
  const [sessions, setSessions] = useState<SessionInfo[]>([])
  const [running, setRunning] = useState(false)
  const [follow, setFollow] = useState(true)
  const [showStyles, setShowStyles] = useState(false)
  const [showAll, setShowAll] = useState(false)
  const [compact, setCompact] = useState(() => load<boolean>('compactPanel') ?? false)
  /** Problems stay until closed. */
  const [message, setMessage] = useState<string | null>(error ?? null)
  /** Good news goes away by itself. */
  const [info, setInfo] = useState<string | null>(null)
  const [question, setQuestion] = useState<Question | null>(null)
  const [marks, setMarks] = useState({ here: 0, across: 0 })
  const [recorder, setRecorder] = useState<Recorder | null>(null)
  const [replay, setReplay] = useState<Replay | null>(null)
  const [sheetRef, sheetHeight] = useCovered()

  const [live] = useState(() => new Live(settings, pointSet.points))
  const [state, setState] = useState<EngineState>(live.engine.state)
  useEffect(() => {
    live.onState = setState
    return () => void (live.onState = () => {})
  }, [live])

  const { awake, gpsProblem } = useSensors(live, running && !replay)

  const refresh = useCallback(
    () => listSessions().then(setSessions, (e: unknown) => setMessage(String(e))),
    [],
  )
  useEffect(() => void refresh(), [refresh, recorder])

  useEffect(() => {
    if (!info) return
    const id = setTimeout(() => setInfo(null), INFO_MS)
    return () => clearTimeout(id)
  }, [info])

  const usePoints = useCallback((set: PointSet) => {
    live.engine.setPoints(set.points)
    live.show(live.engine.state)
    setPointSet(set)
    localStorage.setItem('points', JSON.stringify(set))
  }, [live])

  useEffect(() => {
    fetchData<CheckpointGeoJson>('checkpoints.geojson')
      .then((g) => setStudyPlaces(checkpointsFromGeoJson(g)))
      .catch((e: unknown) => setMessage(String(e)))
    // The study area is always read fresh, so a new version of the file is picked up.
    const stored = load<PointSet>('points')
    if (stored && !isStudyArea(stored)) return
    studyAreaPoints().then(usePoints, (e: unknown) => setMessage(String(e)))
  }, [usePoints])

  const changeSettings = (next: Settings) => {
    setSettings(next)
    localStorage.setItem('settings', JSON.stringify(next))
    if (replay) return replay.setSettings(next)
    const t = Date.now()
    live.log({ type: 'settings', t, settings: next })
    live.change(t, () => live.engine.setSettings(next))
  }

  const changeStyle = (style: MapStyle) => {
    setMapStyle(style)
    setShowStyles(false)
    live.log({ type: 'style', t: Date.now(), style })
  }

  /** Must run from a tap, because iPhone asks for the compass only then. */
  const startSensors = async () => {
    if (running) return
    const compass = await requestCompass()
    if (!compass) setMessage('Compass blocked or missing. Allow motion access for this site; until then direction shows only while you walk.')
    setRunning(true)
    void navigator.storage?.persist?.()
  }

  const startTestWalk = async () => {
    setInfo(null)
    try {
      await startSensors()
      const rec = await Recorder.start(newSession(settings, pointSet, mapStyle), setMessage)
      live.recorder = rec
      live.logAwake()
      setRecorder(rec)
      setMarks({ here: 0, across: 0 })
      setShowAll(false)
    } catch (e) {
      setMessage(`Recording could not start: ${String(e)}`)
    }
  }

  const stopTestWalk = async () => {
    try {
      await recorder?.stop()
      live.recorder = null
      setRecorder(null)
      setInfo('Walk saved on this device. Export it from Saved walks.')
    } catch (e) {
      setMessage(String(e))
    }
  }

  const discardTestWalk = async () => {
    try {
      live.recorder = null
      await recorder?.discard()
      setInfo('Recording deleted.')
    } catch (e) {
      setMessage(`The recording could not be deleted. Delete it from Saved walks. ${String(e)}`)
    }
    setRecorder(null)
  }

  const askDiscard = () =>
    setQuestion({
      title: 'Delete this recording?', text: 'It cannot be restored.', yes: 'Delete', no: 'Keep recording',
      danger: true, preferNo: true, onYes: () => void discardTestWalk(),
    })

  const askStop = () => {
    const short = recorder !== null && Date.now() - recorder.info.startedAt < DISCARD_MS
    setQuestion({
      title: 'Stop recording?', text: 'The walk is saved on this device.', yes: 'Stop', no: 'Keep recording',
      danger: true, onYes: () => void stopTestWalk(),
      ...(short && { other: { text: 'Delete recording', onClick: askDiscard } }),
    })
  }

  const mark = (across: boolean) => {
    live.log({ type: 'mark', t: Date.now(), ...(across && { across }) })
    setMarks((m) => (across ? { ...m, across: m.across + 1 } : { ...m, here: m.here + 1 }))
    navigator.vibrate?.(40)
  }

  const handOver = async (study: StudyInfo, style: MapStyle) => {
    try {
      // Settings and junctions left over from test walks must never reach a participant.
      const set = study.places.source === 'study' ? await studyAreaPoints() : pointSet
      const own = { ...DEFAULT_SETTINGS, mode: GROUP_MODE[study.group] }
      onHandOver(await Recorder.start(newSession(own, set, style, study), setMessage))
    } catch (e) {
      setMessage(`The walk could not start: ${String(e)}`)
      setPage(null)
    }
  }

  const makeTestPlaces = () => {
    const { lat, lon } = live.engine.state
    if (lat === null || lon === null) return
    const set = testCheckpoints({ lat, lon }, pointSet.points)
    setTestPlaces(set)
    localStorage.setItem('testPlaces', JSON.stringify(set))
  }

  const openReplay = (log: WalkLog) => {
    if (log.samples.length === 0) return setMessage('This walk has no data.')
    replay?.pause()
    const r = new Replay(log, settings, (s) => live.show(s))
    setReplay(r)
    setFollow(true)
    setPage(null)
    r.play()
  }

  const closeReplay = () => {
    replay?.pause()
    setReplay(null)
    live.engine = new Engine(settings, pointSet.points)
    live.show(live.engine.state)
  }

  const loadHere = async () => {
    const { lat, lon } = live.engine.state
    if (lat === null || lon === null) throw new Error('No location yet.')
    const [dLat, dLon] = [0.009, 0.009 / Math.cos((lat * Math.PI) / 180)]
    const round = (x: number) => Math.round(x * 1000) / 1000
    const data = await fetchOsm({
      south: round(lat - dLat), north: round(lat + dLat), west: round(lon - dLon), east: round(lon + dLon),
    })
    const points = findDecisionPoints(data)
    if (points.length === 0) throw new Error('No junctions found around here.')
    if (live.recorder) throw new Error('Junctions cannot change while recording.')
    usePoints({ source: `Around you, ${points.length}`, points, lights: findTrafficLights(data) })
  }

  // During a replay the pins fill in as the walk reaches them.
  const replayPlaces = replay?.log.session.study?.places ?? null
  const arrivals = useMemo(
    () => (replay?.log.samples ?? []).filter((s) => visitedBy(s) !== null),
    [replay],
  )
  const replayT = replay ? replay.log.samples[0]!.t + replay.positionMs : 0
  const visited = new Set(arrivals.filter((s) => s.t <= replayT).map((s) => visitedBy(s)!))

  // While recording, the map matters most: everything but the numbers and the buttons waits behind a tap.
  const slim = recorder !== null && !showAll
  return (
    <div className={compact ? 'researcher compact' : 'researcher'} style={{ '--sheet': `${sheetHeight}px` } as React.CSSProperties}>
      <MapView
        stateRef={live.stateRef}
        mapStyle={mapStyle}
        dark={look.dark}
        points={replay ? replay.log.session.points : pointSet.points}
        lights={replay?.log.session.lights ?? pointSet.lights}
        places={replayPlaces}
        visited={visited}
        track={replay?.log ?? null}
        follow={follow}
        zoom={ZOOM}
        coveredBottom={sheetHeight}
        onDrag={() => setFollow(false)}
        onUserMove={(c, zoom) => live.log({ type: 'camera', t: Date.now(), ...c, zoom, follow })}
      />

      <div className="side">
        <button className="round float" aria-label="Tools" onClick={() => setPage('tools')}><Icon name="tools" /></button>
        <button className="round float" aria-label="Map style" aria-expanded={showStyles}
          onClick={() => setShowStyles((v) => !v)}><Icon name="layers" /></button>
        <button
          className={follow && (running || replay) ? 'round float on' : 'round float'}
          aria-label="My location"
          onClick={() => {
            setFollow(true)
            if (!replay) void startSensors()
          }}
        >
          <Icon name="centre" />
        </button>
        {showStyles && (
          <div className="styles float">
            {MAP_STYLES.map(([kind, text]) => (
              <button key={kind} aria-pressed={mapStyle === kind} onClick={() => changeStyle(kind)}>
                {text}{mapStyle === kind && <Icon name="check" />}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="sheet" ref={sheetRef}>
        {info && <div className="message good" role="status">{info}</div>}
        {gpsProblem === 'blocked' ? <LocationHelp /> : gpsProblem && (
          <div className="message" role="alert">{GPS_TEXT[gpsProblem]}</div>
        )}
        {message && (
          <div className="message" role="alert">
            {message}
            <button aria-label="Close message" onClick={() => setMessage(null)}><Icon name="close" /></button>
          </div>
        )}
        <UpdateNotice blocked={recorder !== null} />
        <div className="title">
          <b>{replay ? 'Replay' : recorder ? 'Test walk' : 'Map Study'}</b>
          {recorder && <RecordingTime since={recorder.info.startedAt} />}
          {recorder && (
            <button className="more" aria-label={showAll ? 'Show less' : 'Show more'} aria-expanded={showAll}
              onClick={() => setShowAll((v) => !v)}><Icon name="chevron" /></button>
          )}
          {replay && <button className="text" onClick={closeReplay}>Close</button>}
        </div>
        {!slim && (
          <div className="seg" role="group" aria-label="Map mode">
            {MODES.map(([mode, label]) => (
              <button key={mode} aria-pressed={settings.mode === mode} onClick={() => changeSettings({ ...settings, mode })}>
                {label}
              </button>
            ))}
          </div>
        )}
        {(running || replay) && (
          <SensorData
            s={state}
            awake={replay ? null : awake}
            samples={recorder?.count ?? null}
            all={showAll}
            onToggle={() => setShowAll((v) => !v)}
          />
        )}
        {!slim && (
          <div className="group">
            <button className="r" onClick={() => setPage('hybrid')}>
              Hybrid settings
              <span className="v">{TRIGGERS.find(([t]) => t === settings.trigger)![1]} <Icon name="chevron" /></span>
            </button>
            {!replay && (
              <button className="r" onClick={() => setPage('walks')}>
                Saved walks<span className="v">{sessions.length} <Icon name="chevron" /></span>
              </button>
            )}
          </div>
        )}
        {replay ? (
          <ReplayBar replay={replay} />
        ) : recorder ? (
          <div className="two">
            <button className="primary" onClick={() => mark(false)}>Decision point{marks.here > 0 && ` (${marks.here})`}</button>
            <button className="secondary across" onClick={() => mark(true)}>
              Across the street{marks.across > 0 && ` (${marks.across})`}
            </button>
            <button className="square" aria-label="Stop recording" onClick={askStop}><i className="stop" /></button>
          </div>
        ) : (
          <div className="two">
            <button className="primary" onClick={() => setPage('new')}>New participant walk</button>
            <button className="square" aria-label="Record a test walk" onClick={() => void startTestWalk()}><i className="rec" /></button>
          </div>
        )}
      </div>

      {page === 'new' && (
        <NewWalkPage
          studyPlaces={studyPlaces}
          testPlaces={testPlaces}
          junctions={pointSet.source}
          running={running}
          accuracy={state.accuracy}
          compass={state.compassRaw !== null}
          awake={awake}
          gpsProblem={gpsProblem}
          onCheckPhone={() => void startSensors()}
          onMakeTestPlaces={makeTestPlaces}
          onHandOver={handOver}
          onBack={() => setPage(null)}
        />
      )}
      {page === 'walks' && (
        <WalksPage
          sessions={sessions}
          recordingId={recorder?.info.id ?? null}
          onChanged={refresh}
          onReplay={openReplay}
          onError={(m) => {
            setMessage(m)
            setPage(null)
          }}
          onBack={() => setPage(null)}
        />
      )}
      {page === 'hybrid' && <HybridPage settings={settings} onSettings={changeSettings} onBack={() => setPage(null)} />}
      {page === 'tools' && (
        <ToolsPage
          junctions={pointSet.source}
          canLoadHere={state.lat !== null && !recorder && !replay}
          canChange={!recorder}
          theme={look.theme}
          onTheme={look.onTheme}
          compact={compact}
          onCompact={(on) => {
            setCompact(on)
            localStorage.setItem('compactPanel', JSON.stringify(on))
          }}
          onLoadHere={loadHere}
          onStudyArea={async () => usePoints(await studyAreaPoints())}
          onError={(m) => {
            setMessage(m)
            setPage(null)
          }}
          onBack={() => setPage(null)}
        />
      )}
      <Confirm question={question} onClose={() => setQuestion(null)} />
    </div>
  )
}

function RecordingTime({ since }: { since: number }) {
  const now = useNow()
  return <span className="recording"><i />{clock(Math.max(0, now - since))}</span>
}

const n = (v: number | null, unit: string, digits = 0) => (v === null ? '–' : `${v.toFixed(digits)}${unit}`)

function SensorData({ s, awake, samples, all, onToggle }: {
  s: EngineState
  awake: boolean | null
  samples: number | null
  all: boolean
  onToggle: () => void
}) {
  const main: [string | null, string, string, boolean?][] = [
    [s.accuracy === null ? null : s.accuracy.toFixed(0), 'm', 'GPS error', s.poorGps],
    [s.nearestM === null ? null : s.nearestM.toFixed(0), 'm', 'Junction'],
    [s.heading === null ? null : `${s.heading.toFixed(0)}°`, '', 'Heading'],
    [s.speed === null ? null : s.speed.toFixed(1), 'm/s', 'Speed'],
  ]
  const rows: [string, string, boolean?][] = [
    ['GPS direction', n(s.gpsHeading, '°')],
    ['Compass raw', n(s.compassRaw, '°')],
    ['Compass smooth', n(s.compassSmoothed, '°')],
    ['Heading from', s.headingSource, s.headingSource === 'none'],
    ['Next junction', s.nearest?.kind ?? 'none loaded'],
    ['Walking slowly', s.slow ? 'yes' : 'no'],
    ['Map is', `${s.orientation === 'north' ? 'north-up' : 'heading-up'}, ${s.switches} switches`],
  ]
  if (awake !== null) rows.push(['Screen lock', awake ? 'held off' : 'NOT held off', !awake])
  if (samples !== null) rows.push(['Samples', String(samples)])
  return (
    <>
      <button className="nums" aria-expanded={all} aria-label="Sensor data" onClick={onToggle}>
        {main.map(([value, unit, label, warn]) => (
          <span key={label} className={warn ? 'warn' : undefined}>
            <b>{value ?? '–'}{value !== null && unit && <small> {unit}</small>}</b>
            <span className="cap">{label}</span>
          </span>
        ))}
      </button>
      {all && (
        <dl className="data">
          {rows.map(([k, v, warn]) => (
            <div key={k} className={warn ? 'warn' : undefined}><dt>{k}</dt><dd>{v}</dd></div>
          ))}
        </dl>
      )}
    </>
  )
}

function ReplayBar({ replay }: { replay: Replay }) {
  const [speed, setSpeed] = useState(replay.speed)
  return (
    <div className="replay">
      <button className="round" aria-label={replay.playing ? 'Pause' : 'Play'}
        onClick={() => (replay.playing ? replay.pause() : replay.play())}>
        <Icon name={replay.playing ? 'pause' : 'play'} />
      </button>
      <input
        type="range"
        aria-label="Position in the walk"
        min={0}
        max={replay.durationMs}
        value={replay.positionMs}
        onChange={(e) => replay.seek(Number(e.target.value))}
      />
      <span>{clock(replay.positionMs)}</span>
      <select
        aria-label="Speed"
        value={speed}
        onChange={(e) => {
          replay.speed = Number(e.target.value)
          setSpeed(replay.speed)
        }}
      >
        {[1, 2, 5, 10, 30].map((x) => <option key={x} value={x}>{x}×</option>)}
      </select>
    </div>
  )
}

/** A new version waits until it is accepted, so it can never reload the app during a walk. */
function UpdateNotice({ blocked }: { blocked: boolean }) {
  const { needRefresh: [ready], updateServiceWorker } = useRegisterSW()
  if (!ready || blocked) return null
  return <button className="message" onClick={() => void updateServiceWorker(true)}>New version ready. Tap to update.</button>
}
