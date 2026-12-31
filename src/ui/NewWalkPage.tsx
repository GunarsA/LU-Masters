import { useState } from 'react'
import { warningFor } from '../engine/study.ts'
import type { CheckpointSet, Group, MapStyle, StudyInfo } from '../engine/types.ts'
import type { GpsProblem } from '../sensors/gps.ts'
import { TIME_LIMITS_MIN } from '../study-config.ts'
import { Icon, type IconName } from './icons.tsx'
import { Confirm, LocationHelp, Page, type Question, SelectRow } from './parts.tsx'

const GROUPS: [Group, IconName, string][] = [
  ['G1', 'noMap', 'No map'],
  ['G2', 'north', 'North-up'],
  ['G3', 'turn', 'Rotating'],
]
export const MAP_STYLES = [
  ['minimal', 'Minimal'],
  ['landmarks', 'Landmarks'],
  ['detailed', 'Detailed'],
] as const satisfies readonly (readonly [MapStyle, string])[]

const GOOD_ACCURACY_M = 25

interface Props {
  studyPlaces: CheckpointSet | null
  testPlaces: CheckpointSet | null
  /** Junctions the test checkpoints would use. */
  junctions: string
  running: boolean
  accuracy: number | null
  compass: boolean
  awake: boolean
  gpsProblem: GpsProblem | null
  onCheckPhone: () => void
  onMakeTestPlaces: () => void
  onHandOver: (study: StudyInfo, style: MapStyle) => Promise<void>
  onBack: () => void
}

export function NewWalkPage(p: Props) {
  const [code, setCode] = useState('')
  const [group, setGroup] = useState<Group | null>(null)
  const [source, setSource] = useState<'study' | 'test'>('study')
  const [style, setStyle] = useState<MapStyle>('minimal')
  const [limit, setLimit] = useState(String(TIME_LIMITS_MIN[0]))
  const [question, setQuestion] = useState<Question | null>(null)
  const [busy, setBusy] = useState(false)

  const places = source === 'study' ? p.studyPlaces : p.testPlaces
  const n = Number(code)
  const step = (by: number) => setCode(String(Math.min(99, Math.max(1, n + by))))
  const located = p.accuracy !== null && p.accuracy <= GOOD_ACCURACY_M

  const handOver = async () => {
    if (!group || !places) return
    setBusy(true)
    const limitMin = Number(limit)
    await p.onHandOver(
      {
        participant: code.padStart(2, '0'),
        group,
        limitMin,
        warningMin: warningFor(limitMin),
        places: group === 'G1' ? { ...places, checkpoints: [] } : places,
      },
      style,
    )
    setBusy(false)
  }

  const problems = [
    !located && 'the location is missing or inaccurate',
    !p.compass && 'the compass is not working',
    !p.awake && 'the screen may lock',
    source === 'study' && places?.placeholder && group !== 'G1' && 'the checkpoints are placeholders',
    limit !== String(TIME_LIMITS_MIN[0]) && `the time limit is ${limit} minutes`,
    source === 'test' && 'test checkpoints are chosen',
  ].filter((x) => typeof x === 'string')

  const tryHandOver = () => {
    if (problems.length === 0) return void handOver()
    const list = new Intl.ListFormat('en-GB').format(problems)
    setQuestion({
      title: 'Hand over anyway?',
      text: `${list[0]!.toUpperCase()}${list.slice(1)}.`,
      yes: 'Hand to participant',
      no: 'Go back',
      onYes: () => void handOver(),
    })
  }

  const mark = (ok: boolean, text?: string) =>
    !p.running ? <span className="v">Not checked</span>
    : ok ? <span className="v ok">{text} <Icon name="check" /></span>
    : <span className="v bad">{text ?? 'Not working'}</span>

  return (
    <Page
      title="New walk"
      onBack={p.onBack}
      foot={
        p.running ? (
          <>
            <p className="hint centred">The time starts when you tap this.</p>
            <button className="primary" disabled={busy || !group || n < 1 || !places} onClick={tryHandOver}>
              {!group || n < 1 ? 'Choose a code and group' : 'Hand to participant'}
            </button>
          </>
        ) : (
          <button className="primary" onClick={p.onCheckPhone}>Check this phone</button>
        )
      }
    >
      <div className="group">
        <div className="r tall">
          Participant code
          <span className="step">
            <button aria-label="Lower code" onClick={() => step(-1)}><Icon name="minus" /></button>
            <input
              aria-label="Participant code"
              inputMode="numeric"
              placeholder="–"
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 2))}
              onBlur={() => setCode(n > 0 ? String(n).padStart(2, '0') : '')}
            />
            <button aria-label="Higher code" onClick={() => step(1)}><Icon name="plus" /></button>
          </span>
        </div>
      </div>

      <div className="label">Group</div>
      <div className="groups">
        {GROUPS.map(([g, icon, text]) => (
          <button key={g} aria-pressed={group === g} onClick={() => setGroup(g)}>
            <Icon name={icon} />
            <span><b>{g}</b><span className="cap">{text}</span></span>
          </button>
        ))}
      </div>

      <div className="group">
        <SelectRow
          label="Checkpoints"
          value={source}
          options={[
            ['study', p.studyPlaces ? `Study area, ${p.studyPlaces.checkpoints.length}` : 'Study area (not loaded)'],
            ...(p.testPlaces ? [['test', `Test, ${p.testPlaces.checkpoints.length}`] as const] : []),
          ]}
          onChange={setSource}
        />
        <SelectRow label="Map style" value={style} options={MAP_STYLES} onChange={setStyle} />
        <SelectRow
          label="Time limit"
          value={limit}
          options={TIME_LIMITS_MIN.map((m) => [String(m), m === TIME_LIMITS_MIN[0] ? `${m} min` : `${m} min (test)`] as const)}
          onChange={setLimit}
        />
        <button
          className="r link"
          disabled={p.accuracy === null}
          onClick={() => {
            p.onMakeTestPlaces()
            setSource('test')
          }}
        >
          Test checkpoints around me
        </button>
      </div>
      {source === 'study' && places?.placeholder && (
        <p className="hint warn">The study checkpoints are placeholders. The real places are not chosen yet.</p>
      )}
      {source === 'test' && (
        <p className="hint">
          Stored only on this phone. Junctions: {p.junctions}. For G3 away from the study area, load the
          junctions around you first (Tools), or the map will not rotate.
        </p>
      )}

      <div className="label">Phone check</div>
      <div className="group">
        <div className="r">
          Location
          {mark(located, p.accuracy !== null ? `±${Math.round(p.accuracy)} m` : p.gpsProblem === 'blocked' ? 'Blocked' : p.gpsProblem === 'unsupported' ? 'Not available' : 'Searching…')}
        </div>
        <div className="r">Compass (motion access){mark(p.compass)}</div>
        <div className="r">Screen stays on{mark(p.awake)}</div>
      </div>
      {p.gpsProblem === 'blocked' ? <LocationHelp /> : (
        <p className="hint">
          The phone may ask twice: about motion, for the compass, and about location. Both are needed.
        </p>
      )}
      <Confirm question={question} onClose={() => setQuestion(null)} />
    </Page>
  )
}
