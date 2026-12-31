// Replays recorded walks through the hybrid switching and scores them against the tapped points.
// Usage: npm run score -- logs/walk.json [more.json] [--streetRadiusM=30] [--trigger=both] ...
//        npm run score -- logs/walk.json --lights=logs/traffic_lights.geojson   (for walks without lights in the log)
// Any setting from src/engine/settings.ts can be given; the rest come from the log.
import { readFileSync } from 'node:fs'
import type { LatLon } from '../src/engine/geo.ts'
import { lightsFromGeoJson, type LightsGeoJson } from '../src/engine/osm.ts'
import { findStops, LIGHT_M, type MarkResult, scoreWalk } from '../src/engine/score.ts'
import { DEFAULT_SETTINGS, type Settings } from '../src/engine/settings.ts'
import { parseWalkLog } from '../src/engine/types.ts'

const files: string[] = []
const overrides: Record<string, string | number> = {}
let lightsFile: LatLon[] | undefined
for (const arg of process.argv.slice(2)) {
  const m = /^--(\w+)=(.+)$/.exec(arg)
  if (!m) {
    files.push(arg)
    continue
  }
  const [, key, value] = m as unknown as [string, string, string]
  if (key === 'lights') {
    lightsFile = lightsFromGeoJson(JSON.parse(readFileSync(value, 'utf8')) as LightsGeoJson)
    continue
  }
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
  // Walks without `passedM` were recorded before it existed, so it was off.
  const before = { ...DEFAULT_SETTINGS }
  before.passedM = 0
  const settings = { ...before, ...log.session.settings, ...overrides } as Settings
  const s = scoreWalk(log, settings)
  const rate = (m: MarkResult[]) =>
    m.length ? `${m.filter((x) => x.hit).length} of ${m.length}` : 'none tapped'
  console.log(`\n${file}`)
  console.log(`  Decision points with the map already heading-up: ${rate(s.marks)}, ${s.chanceHits.toFixed(1)} expected by chance`)
  console.log(`    near a street junction: ${rate(s.marks.filter((m) => m.nearestKind === 'street'))}`)
  console.log(`    near a park path fork:  ${rate(s.marks.filter((m) => m.nearestKind === 'path'))}`)
  console.log(`  Junctions tapped as across the street: ${s.across.length}`)
  console.log(
    `  Switches to heading-up: ${s.switchesToHeading}, of which false: ${s.falseSwitches}, only for a junction across the street: ${s.acrossSwitches}`,
  )
  console.log(`  Flicker (two switches within 10 s): ${s.flickers}`)
  console.log(`  Time heading-up: ${Math.round(s.headingShare * 100)}%`)
  console.log(`  Median GPS accuracy: ${s.medianAccuracyM?.toFixed(0) ?? '–'} m`)
  console.log(`  App hidden or closed: ${s.hiddenS.toFixed(0)} s`)
  console.log(`  Long gaps between fixes while open (normal when standing still): ${s.longGaps}, ${s.longGapS.toFixed(0)} s in total`)
  for (const m of s.marks.filter((x) => !x.hit)) {
    const at = ((m.t - log.session.startedAt) / 60000).toFixed(1)
    console.log(`  Missed at ${at} min, nearest known junction ${m.nearestM?.toFixed(0) ?? '–'} m away`)
  }
  const lights = lightsFile ?? log.session.lights
  const stops = findStops(log, lights)
  console.log(`  Stops of 5 s or more: ${stops.length}${lights ? '' : ' (no traffic light data, use --lights)'}`)
  for (const stop of stops) {
    const at = ((stop.t - log.session.startedAt) / 60000).toFixed(1)
    const waiting = stop.lightM !== null && stop.lightM <= LIGHT_M ? ', possibly waiting at a light' : ''
    console.log(
      `    ${at} min, ${stop.durationS.toFixed(0)} s, junction ${stop.junctionM?.toFixed(0) ?? '–'} m, light ${stop.lightM?.toFixed(0) ?? '–'} m${waiting}`,
    )
  }
}

function fail(message: string): never {
  console.error(message)
  process.exit(1)
}
