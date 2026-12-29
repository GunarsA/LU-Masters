import type { EngineState } from '../engine/engine.ts'

const n = (v: number | null, unit: string, digits = 0) => (v === null ? '–' : `${v.toFixed(digits)}${unit}`)

export function DebugPanel({ s, awake, samples }: { s: EngineState; awake: boolean; samples: number | null }) {
  const rows: [string, string, boolean?][] = [
    ['GPS accuracy', n(s.accuracy, ' m'), s.poorGps],
    ['Speed', n(s.speed, ' m/s', 1) + (s.slow ? ' (slow)' : '')],
    ['GPS direction', n(s.gpsHeading, '°')],
    ['Compass raw', n(s.compassRaw, '°')],
    ['Compass smooth', n(s.compassSmoothed, '°')],
    ['Heading used', `${n(s.heading, '°')} ${s.headingSource}`, s.headingSource === 'none'],
    ['Next junction', s.nearest ? `${n(s.nearestM, ' m')} ${s.nearest.kind}` : 'none loaded'],
    ['Map is', `${s.orientation === 'north' ? 'north-up' : 'heading-up'}, ${s.switches} switches`],
    ['Screen lock', awake ? 'held off' : 'NOT held off', !awake],
  ]
  if (samples !== null) rows.push(['Samples', String(samples)])
  return (
    <dl className="debug">
      {rows.map(([k, v, warn]) => (
        <div key={k} className={warn ? 'warn' : undefined}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  )
}
