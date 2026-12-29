import { useCallback, useEffect, useRef, useState } from 'react'
import { useRegisterSW } from 'virtual:pwa-register/react'
import { Engine, type EngineState } from '../engine/engine.ts'
import { fetchOsm, findDecisionPoints, pointsFromGeoJson, type PointsGeoJson } from '../engine/osm.ts'
import { DEFAULT_SETTINGS, type MapMode, type Settings } from '../engine/settings.ts'
import type { DecisionPoint, Sample, WalkLog } from '../engine/types.ts'
import { Recorder } from '../log/store.ts'
import { Replay } from '../replay/replay.ts'
import { requestCompass, startCompass } from '../sensors/compass.ts'
import { startGps } from '../sensors/gps.ts'
import { keepAwake } from '../sensors/wakeLock.ts'
import { DebugPanel } from './DebugPanel.tsx'
import { MapView } from './MapView.tsx'
import { Menu } from './Menu.tsx'

interface PointSet {
  source: string
  points: DecisionPoint[]
}

const NO_POINTS: PointSet = { source: 'No junctions loaded', points: [] }
const MODES: [MapMode, string][] = [
  ['north', 'North-up'],
  ['heading', 'Heading-up'],
  ['hybrid', 'Hybrid'],
]

function load<T>(key: string): T | null {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null') as T | null
  } catch {
    return null
  }
}

async function studyAreaPoints(): Promise<PointSet> {
  const res = await fetch(`${import.meta.env.BASE_URL}data/decision_points.geojson`)
  if (!res.ok) throw new Error('The study area junctions could not be loaded.')
  const points = pointsFromGeoJson((await res.json()) as PointsGeoJson)
  return { source: `Study area, ${points.length} junctions`, points }
}

export function App() {
  const [settings, setSettings] = useState<Settings>(() => ({ ...DEFAULT_SETTINGS, ...load<Settings>('settings') }))
  const [pointSet, setPointSet] = useState<PointSet>(() => load<PointSet>('points') ?? NO_POINTS)
  const [started, setStarted] = useState(false)
  const [follow, setFollow] = useState(true)
  const [showDebug, setShowDebug] = useState(true)
  const [showMenu, setShowMenu] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [awake, setAwake] = useState(false)
  const [marks, setMarks] = useState(0)
  const [recorder, setRecorder] = useState<Recorder | null>(null)
  const [replay, setReplay] = useState<Replay | null>(null)

  const engine = useRef<Engine>(null as unknown as Engine)
  engine.current ??= new Engine(settings, pointSet.points)
  const [state, setState] = useState<EngineState>(engine.current.state)
  const stateRef = useRef(state)
  const recorderRef = useRef<Recorder | null>(null)

  const show = useCallback((s: EngineState) => {
    stateRef.current = s
    setState(s)
  }, [])

  const record = useCallback((s: Sample) => recorderRef.current?.add(s), [])

  /** Logs a switch whether a sensor sample or the mode buttons caused it. */
  const track = useCallback(
    (t: number, change: () => void) => {
      const before = engine.current.state.orientation
      change()
      const s = engine.current.state
      if (s.orientation !== before) record({ type: 'switch', t, orientation: s.orientation, nearestM: s.nearestM })
      show(s)
    },
    [record, show],
  )

  const onSample = useCallback(
    (s: Sample) => {
      record(s)
      track(s.t, () => engine.current.push(s))
    },
    [record, track],
  )

  const usePoints = useCallback((set: PointSet) => {
    engine.current.setPoints(set.points)
    show(engine.current.state)
    setPointSet(set)
    localStorage.setItem('points', JSON.stringify(set))
  }, [show])

  useEffect(() => {
    // The study area is always read fresh, so a new version of the file is picked up.
    const stored = load<PointSet>('points')
    if (stored && !stored.source.startsWith('Study area')) return
    studyAreaPoints().then(usePoints, (e: unknown) => setMessage(String(e)))
  }, [usePoints])

  // Live sensors run from Start on, except during a replay.
  useEffect(() => {
    if (!started || replay) return
    const stops = [
      startGps((s) => {
        setMessage((m) => (m?.startsWith('No location') ? null : m))
        onSample(s)
      }, setMessage),
      startCompass(onSample),
      keepAwake(setAwake),
    ]
    return () => stops.forEach((stop) => stop())
  }, [started, replay, onSample])

  useEffect(() => {
    const onVisibility = () => {
      record({ type: 'visibility', t: Date.now(), visible: document.visibilityState === 'visible' })
      if (document.visibilityState === 'hidden') void recorderRef.current?.flush()
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => document.removeEventListener('visibilitychange', onVisibility)
  }, [record])

  const changeSettings = (next: Settings) => {
    setSettings(next)
    localStorage.setItem('settings', JSON.stringify(next))
    if (replay) return replay.setSettings(next)
    const t = Date.now()
    record({ type: 'settings', t, settings: next })
    track(t, () => engine.current.setSettings(next))
  }

  const start = async () => {
    const compass = await requestCompass()
    if (!compass) setMessage('Compass blocked or missing. Allow motion access for this site; until then direction shows only while you walk.')
    setStarted(true)
    void navigator.storage?.persist?.()
  }

  const startRecording = async () => {
    try {
      const now = Date.now()
      const rec = await Recorder.start(
        {
          id: crypto.randomUUID(),
          startedAt: now,
          endedAt: null,
          appVersion: __APP_VERSION__,
          userAgent: navigator.userAgent,
          screen: `${screen.width}x${screen.height}@${devicePixelRatio}`,
          settings,
          points: pointSet.points,
          pointsSource: pointSet.source,
        },
        setMessage,
      )
      recorderRef.current = rec
      setRecorder(rec)
      setMarks(0)
      if (!awake) record({ type: 'note', t: now, text: 'screen lock not held off' })
    } catch (e) {
      setMessage(`Recording could not start: ${String(e)}`)
    }
  }

  const stopRecording = async () => {
    if (!confirm('Stop recording?')) return
    const rec = recorderRef.current
    recorderRef.current = null
    setRecorder(null)
    await rec?.stop()
    setMessage('Walk saved on this device. Export it from the menu.')
  }

  const mark = () => {
    record({ type: 'mark', t: Date.now() })
    setMarks((m) => m + 1)
    navigator.vibrate?.(40)
  }

  const openReplay = (log: WalkLog) => {
    if (log.samples.length === 0) return setMessage('This walk has no data.')
    replay?.pause()
    const r = new Replay(log, settings, show)
    setReplay(r)
    setFollow(true)
    setShowMenu(false)
    r.play()
  }

  const closeReplay = () => {
    replay?.pause()
    setReplay(null)
    engine.current = new Engine(settings, pointSet.points)
    show(engine.current.state)
  }

  const loadHere = async () => {
    const { lat, lon } = engine.current.state
    if (lat === null || lon === null) throw new Error('No location yet.')
    const [dLat, dLon] = [0.009, 0.009 / Math.cos((lat * Math.PI) / 180)]
    const round = (x: number) => Math.round(x * 1000) / 1000
    const points = findDecisionPoints(
      await fetchOsm({
        south: round(lat - dLat), north: round(lat + dLat), west: round(lon - dLon), east: round(lon + dLon),
      }),
    )
    if (points.length === 0) throw new Error('No junctions found around here.')
    if (recorderRef.current) throw new Error('Junctions cannot change while recording.')
    usePoints({ source: `Around you, ${points.length} junctions, loaded ${new Date().toLocaleDateString('lv-LV')}`, points })
  }

  return (
    <>
      <MapView
        stateRef={stateRef}
        points={replay ? replay.log.session.points : pointSet.points}
        track={replay?.log ?? null}
        follow={follow}
        onDrag={() => setFollow(false)}
        onUserMove={(c, zoom) => record({ type: 'camera', t: Date.now(), ...c, zoom, follow })}
      />

      <div className="top">
        {showDebug && (started || replay) && (
          <DebugPanel s={state} awake={awake} samples={recorder ? recorder.count : null} />
        )}
        <div className="top-buttons">
          <button onClick={() => setShowMenu(true)}>Menu</button>
          <button onClick={() => setShowDebug((v) => !v)}>{showDebug ? 'Hide data' : 'Show data'}</button>
          {!follow && <button className="primary" onClick={() => setFollow(true)}>Centre</button>}
        </div>
      </div>

      <div className="bottom">
        {message && <button className="message" onClick={() => setMessage(null)}>{message}</button>}
        <UpdateNotice blocked={recorder !== null} />
        {replay && <ReplayBar replay={replay} onClose={closeReplay} />}
        <div className="modes" role="group" aria-label="Map mode">
          {MODES.map(([mode, label]) => (
            <button
              key={mode}
              aria-pressed={settings.mode === mode}
              onClick={() => changeSettings({ ...settings, mode })}
            >
              {label}
            </button>
          ))}
        </div>
        {!replay && !started && <button className="big primary" onClick={() => void start()}>Start</button>}
        {!replay && started && !recorder && (
          <button className="big record" onClick={() => void startRecording()}>Record a walk</button>
        )}
        {recorder && (
          <div className="row">
            <button className="big primary grow" onClick={mark}>Decision point ({marks})</button>
            <button className="big record" onClick={() => void stopRecording()}>Stop</button>
          </div>
        )}
      </div>

      {showMenu && (
        <Menu
          settings={settings}
          onSettings={changeSettings}
          pointsLabel={pointSet.source}
          canLoadHere={state.lat !== null && !recorder && !replay}
          recordingId={recorder?.info.id ?? null}
          onLoadHere={loadHere}
          onStudyArea={async () => usePoints(await studyAreaPoints())}
          onReplay={openReplay}
          onError={setMessage}
          onClose={() => setShowMenu(false)}
        />
      )}
    </>
  )
}

function ReplayBar({ replay, onClose }: { replay: Replay; onClose: () => void }) {
  const [speed, setSpeed] = useState(replay.speed)
  const clock = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`
  return (
    <div className="replay">
      <button onClick={() => (replay.playing ? replay.pause() : replay.play())}>
        {replay.playing ? 'Pause' : 'Play'}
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
      <button onClick={onClose}>Close</button>
    </div>
  )
}

/** A new version waits until it is accepted, so it can never reload the app during a walk. */
function UpdateNotice({ blocked }: { blocked: boolean }) {
  const { needRefresh: [ready], updateServiceWorker } = useRegisterSW()
  if (!ready || blocked) return null
  return <button className="message" onClick={() => void updateServiceWorker(true)}>New version ready. Tap to update.</button>
}
