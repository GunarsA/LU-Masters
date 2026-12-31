import { useCallback, useEffect, useRef, useState } from 'react'
import { zoomToShow } from '../engine/geo.ts'
import { StudyWalk } from '../engine/study.ts'
import type { Sample, SessionInfo, WalkLog } from '../engine/types.ts'
import { exportLog } from '../log/export.ts'
import { Live } from '../log/live.ts'
import { readLog, Recorder } from '../log/store.ts'
import { requestCompass } from '../sensors/compass.ts'
import type { GpsProblem } from '../sensors/gps.ts'
import { Icon } from './icons.tsx'
import { MapView } from './MapView.tsx'
import { clock, Confirm, type Question, useCovered, useNow } from './parts.tsx'
import { HoldCorner, PinPad } from './PinPad.tsx'
import { useSensors } from './useSensors.ts'

/** Limits for the first view, which shows all checkpoints. The same rule for every group with a map. */
const MIN_ZOOM = 14.5
const MAX_ZOOM = 16
const TOAST_MS = 5000
const SAVE_FAILED = 'Datus neizdodas saglabāt. Parādi telefonu pētniekam.'
const GPS_TEXT: Record<GpsProblem, string> = {
  unsupported: 'Atrašanās vieta nav pieejama. Parādi telefonu pētniekam.',
  blocked: 'Atrašanās vieta ir bloķēta. Parādi telefonu pētniekam.',
  waiting: 'Meklē atrašanās vietu…',
}

interface Props {
  log: WalkLog
  /** Null after a reload: recording goes on once the participant taps, because iPhone needs a tap for the compass. */
  recorder: Recorder | null
  /** Back to the researcher view. */
  onExit: () => void
}

/** The locked view. Everything a participant can read is in Latvian. */
export function ParticipantView({ log, recorder, onExit }: Props) {
  const study = log.session.study!
  const [session, setSession] = useState<SessionInfo>(log.session)
  const [running, setRunning] = useState(recorder !== null)
  const [live] = useState(() => {
    const l = new Live(log.session.settings, log.session.points)
    l.restore(log.samples)
    l.recorder = recorder
    return l
  })
  const [walk] = useState(() => {
    const w = new StudyWalk(study, log.session.startedAt)
    log.samples.forEach((s) => w.push(s))
    return w
  })
  const [zoom] = useState(() => {
    const { start, checkpoints } = study.places
    // Space for the pins, the bar at the top and the buttons at the bottom.
    const fit = zoomToShow(start, checkpoints, window.innerWidth / 2 - 24, window.innerHeight / 2 - 150)
    return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, fit))
  })
  const [visited, setVisited] = useState<ReadonlySet<string>>(() => new Set(walk.visited))
  const [follow, setFollow] = useState(true)
  const [toast, setToast] = useState<{ text: string; good: boolean } | null>(null)
  const [question, setQuestion] = useState<Question | null>(null)
  const [locked, setLocked] = useState<'yes' | 'pin' | 'no'>('yes')
  const finishLogged = useRef(false)
  const endedEarly = useRef(false)
  const [bottomRef, coveredBottom] = useCovered()

  const now = useNow()
  const ended = session.endedAt !== null
  const { leftMs, phase } = walk.clock(now)
  const hasMap = study.group !== 'G1'

  const saveFailed = useCallback(() => setToast({ text: SAVE_FAILED, good: false }), [])
  useEffect(() => {
    if (live.recorder) live.recorder.onError = saveFailed
  }, [live, saveFailed])

  useEffect(() => {
    if (!toast) return
    const id = setTimeout(() => setToast(null), TOAST_MS)
    return () => clearTimeout(id)
  }, [toast])

  useEffect(() => {
    if (phase !== 'walking' && !ended) navigator.vibrate?.([200, 100, 200])
  }, [phase, ended])

  const arrived = useCallback(() => {
    setVisited(new Set(walk.visited))
    setToast({ text: 'Vieta sasniegta!', good: true })
    navigator.vibrate?.(200)
  }, [walk])

  const onSample = useCallback((s: Sample) => {
    const arrival = walk.push(s)
    if (!arrival) return
    live.log(arrival)
    arrived()
  }, [walk, live, arrived])

  const { gpsProblem } = useSensors(live, running && !ended, onSample)

  const here = () => {
    const tap = walk.here(Date.now())
    live.log(tap)
    if (tap.checkpoint !== null) return arrived()
    setToast({
      text: tap.distanceM === null ? GPS_TEXT.waiting : 'Tuvumā nav neapmeklētas vietas.',
      good: false,
    })
  }

  const goOn = async () => {
    await requestCompass()
    live.recorder ??= Recorder.resume(log, saveFailed)
    live.event({ type: 'resume', t: Date.now() })
    setRunning(true)
  }

  const finish = async (by: 'participant' | 'researcher') => {
    const rec = (live.recorder ??= Recorder.resume(log, saveFailed))
    if (!finishLogged.current) {
      const t = Date.now()
      endedEarly.current = !walk.canFinish(t)
      live.log({ type: 'finish', t, by })
      finishLogged.current = true
    }
    try {
      const done = await rec.stop({ endedEarly: endedEarly.current })
      live.recorder = null
      if (by === 'researcher') return onExit()
      setSession(done)
    } catch {
      setLocked('yes')
      saveFailed()
    }
  }

  const sendFile = async () => {
    try {
      await exportLog(await readLog(session))
    } catch {
      setToast({ text: 'Eksports neizdevās. Parādi telefonu pētniekam.', good: false })
    }
  }

  const askFinish = () =>
    setQuestion({
      title: 'Beigt pastaigu?',
      text: 'Beidz to tikai tad, kad esi atgriezies sākumpunktā.',
      yes: 'Beigt pastaigu',
      no: 'Turpināt',
      onYes: () => void finish('participant'),
    })

  const askFinishEarly = () =>
    setQuestion({
      title: 'Vai tiešām beigt pastaigu?',
      text: 'To vairs nevarēs turpināt.',
      yes: 'Beigt agrāk',
      no: 'Turpināt pastaigu',
      preferNo: true,
      onYes: () => void finish('participant'),
    })

  const wrapUp = !walk.canFinish(now) ? null
    : phase === 'over' ? { title: 'Laiks ir beidzies', text: 'Lūdzu, atgriezies sākumpunktā.' }
    : walk.allVisited ? { title: 'Visas vietas apmeklētas!', text: 'Lūdzu, atgriezies sākumpunktā.' }
    : { title: 'Laiks tuvojas beigām', text: 'Sāc doties atpakaļ uz sākumpunktu.' }

  // Rounded up, so 0:00 appears exactly when the time is over.
  const left = clock(Math.ceil(leftMs / 1000) * 1000)

  const notes = (
    <>
      {gpsProblem && !ended && <div className="toast float">{GPS_TEXT[gpsProblem]}</div>}
      {toast && (
        <div className="toast float" role="status">
          {toast.good && <span className="badge"><Icon name="check" /></span>}
          {toast.text}
        </div>
      )}
    </>
  )

  return (
    <div className="participant">
      {ended ? (
        <div className="end">
          <div className="tick"><Icon name="check" /></div>
          <h1>Paldies!</h1>
          <p>Pastaiga ir pabeigta un saglabāta. Lūdzu, parādi telefonu pētniekam.</p>
          <div className="sum">
            <div>
              <b>{Math.max(1, Math.round((session.endedAt! - session.startedAt) / 60_000))} min</b>
              <span className="cap">Pavadītais laiks</span>
            </div>
            {hasMap && (
              <div><b>{visited.size} no {walk.total}</b><span className="cap">Apmeklētās vietas</span></div>
            )}
          </div>
          <div className="notes">{notes}</div>
          <div className="foot"><button className="primary" onClick={() => void sendFile()}>Eksportēt datus</button></div>
        </div>
      ) : !running ? (
        <div className="end">
          <div className="tick wait"><Icon name="play" /></div>
          <h1>Turpināt pastaigu</h1>
          <p>Lietotne tika aizvērta. Pastaigas dati ir saglabāti, un laiks turpina iet.</p>
          <div className="sum"><div><b>{left}</b><span className="cap">Atlicis</span></div></div>
          <div className="notes">{notes}</div>
          <div className="foot">
            <button className="primary" onClick={() => void goOn()}>Turpināt</button>
            {/* Nobody should need the researcher or the PIN to stop. */}
            <button className="quiet" onClick={wrapUp ? askFinish : askFinishEarly}>
              {wrapUp ? 'Beigt pastaigu' : 'Beigt agrāk'}
            </button>
          </div>
        </div>
      ) : (
        <>
          {hasMap && (
            <MapView
              stateRef={live.stateRef}
              mapStyle={session.mapStyle ?? 'minimal'}
              places={study.places}
              visited={visited}
              follow={follow}
              zoom={zoom}
              coveredTop={100}
              coveredBottom={coveredBottom}
              onDrag={() => setFollow(false)}
              onUserMove={(c, z) => live.log({ type: 'camera', t: Date.now(), ...c, zoom: z, follow })}
            />
          )}
          <div className="head">
            {hasMap && (
              <div className="bar float">
                <div className="left"><span className="time">{left}</span><small>atlicis</small></div>
                <div className="right">
                  <div className="ticks">
                    {study.places.checkpoints.map((c, i) => <i key={c.id} className={i < visited.size ? 'on' : undefined} />)}
                  </div>
                  <small>{visited.size} no {walk.total} vietām</small>
                </div>
              </div>
            )}
            {!wrapUp && <button className="early float" onClick={askFinishEarly}>Beigt agrāk</button>}
            {notes}
          </div>
          {!hasMap && <div className="only-time"><span>{left}</span><small>atlicis</small></div>}
          <div className="act" ref={bottomRef}>
            {hasMap && (
              <div className="act-row">
                {walk.allVisited ? <span /> : <button className="pill float" onClick={here}>Esmu klāt</button>}
                <button
                  className={follow ? 'round float on' : 'round float'}
                  aria-label="Rādīt manu atrašanās vietu"
                  onClick={() => setFollow(true)}
                >
                  <Icon name="centre" />
                </button>
              </div>
            )}
            {wrapUp && (
              <div className="panel float">
                <b>{wrapUp.title}</b>
                <p>{wrapUp.text}</p>
                <button className="primary" onClick={askFinish}>Beigt pastaigu</button>
              </div>
            )}
          </div>
        </>
      )}

      <HoldCorner onHeld={() => {
          setQuestion(null)
          setLocked('pin')
        }} />
      {locked === 'pin' && (
        <PinPad onCancel={() => setLocked('yes')} onCorrect={() => (ended ? onExit() : setLocked('no'))} />
      )}
      {locked === 'no' && (
        <div className="shade">
          <div className="dialog" role="dialog" aria-label="Researcher">
            <b>Participant {study.participant}, {study.group}</b>
            <p>The walk is still {running ? 'being recorded' : 'open'}. Ending it saves it on this phone.</p>
            <button className="primary" onClick={() => setLocked('yes')}>Back to participant</button>
            <button
              className="secondary danger"
              onClick={() =>
                setQuestion({
                  title: 'End this walk?', text: 'It cannot be continued afterwards.', yes: 'End walk', no: 'Cancel',
                  danger: true, onYes: () => void finish('researcher'),
                })}
            >
              End walk
            </button>
          </div>
        </div>
      )}
      <Confirm question={question} onClose={() => setQuestion(null)} />
    </div>
  )
}
