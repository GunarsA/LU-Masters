// Replays recorded walks through the hybrid switching and scores them against the tapped points.
// Usage: npm run score -- logs/walk.json [more.json] [--streetRadiusM=30] [--trigger=both] ...
// Any setting from src/engine/settings.ts can be given; the rest come from the log.
import { readFileSync } from 'node:fs'
import { scoreWalk, type MarkResult } from '../src/engine/score.ts'
import { DEFAULT_SETTINGS, type Settings } from '../src/engine/settings.ts'
import { parseWalkLog } from '../src/engine/types.ts'

const files: string[] = []
const overrides: Record<string, string | number> = {}
for (const arg of process.argv.slice(2)) {
  const m = /^--(\w+)=(.+)$/.exec(arg)
  if (!m) {
    files.push(arg)
    continue
  }
  const [, key, value] = m as unknown as [string, string, string]
  if (!(key in DEFAULT_SETTINGS)) fail(`Unknown setting "${key}". Known: ${Object.keys(DEFAULT_SETTINGS).join(', ')}`)
  if (key === 'trigger') {
    if (!['distance', 'slowdown', 'both'].includes(value)) fail('trigger must be distance, slowdown or both')
    overrides[key] = value
  } else if (key === 'mode') fail('Scoring always uses hybrid mode.')
  else if (Number.isNaN(Number(value))) fail(`${key} must be a number`)
  else overrides[key] = Number(value)
}
if (files.length === 0) fail('Usage: npm run score -- <walk.json> [--setting=value ...]')

for (const file of files) {
  const log = parseWalkLog(readFileSync(file, 'utf8'))
  const settings = { ...DEFAULT_SETTINGS, ...log.session.settings, ...overrides } as Settings
  const s = scoreWalk(log, settings)
  const rate = (m: MarkResult[]) =>
    m.length ? `${m.filter((x) => x.hit).length} of ${m.length}` : 'none tapped'
  console.log(`\n${file}`)
  console.log(`  Decision points with the map already heading-up: ${rate(s.marks)}`)
  console.log(`    near a street junction: ${rate(s.marks.filter((m) => m.nearestKind === 'street'))}`)
  console.log(`    near a park path fork:  ${rate(s.marks.filter((m) => m.nearestKind === 'path'))}`)
  console.log(`  Switches to heading-up: ${s.switchesToHeading}, of which false: ${s.falseSwitches}`)
  console.log(`  Flicker (two switches within 10 s): ${s.flickers}`)
  console.log(`  Time heading-up: ${Math.round(s.headingShare * 100)}%`)
  console.log(`  Median GPS accuracy: ${s.medianAccuracyM?.toFixed(0) ?? '–'} m`)
  console.log(`  App hidden or closed: ${s.hiddenS.toFixed(0)} s`)
  console.log(`  Long gaps between fixes while open (normal when standing still): ${s.longGaps}, ${s.longGapS.toFixed(0)} s in total`)
  for (const m of s.marks.filter((x) => !x.hit)) {
    const at = ((m.t - log.session.startedAt) / 60000).toFixed(1)
    console.log(`  Missed at ${at} min, nearest known junction ${m.nearestM?.toFixed(0) ?? '–'} m away`)
  }
}

function fail(message: string): never {
  console.error(message)
  process.exit(1)
}
