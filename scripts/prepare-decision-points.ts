// Downloads OpenStreetMap data and writes public/data/decision_points.geojson, with traffic_lights.geojson next to it.
// Usage: npm run points                                      (study area)
//        npm run points -- south,west,north,east [out.geojson]
import { writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fetchOsm, findDecisionPoints, findTrafficLights, lightsToGeoJson, pointsToGeoJson } from '../src/engine/osm.ts'

const STUDY_AREA = '56.955,24.095,56.970,24.125'
const [box = STUDY_AREA, out = 'public/data/decision_points.geojson'] = process.argv.slice(2)
const [south, west, north, east] = box.split(',').map(Number)
if ([south, west, north, east].some((n) => n === undefined || Number.isNaN(n))) {
  console.error('Give the area as south,west,north,east in degrees.')
  process.exit(1)
}

const data = await fetchOsm(
  { south: south!, west: west!, north: north!, east: east! },
  { 'User-Agent': 'map-study-app-prepare/0.1' },
)
const points = findDecisionPoints(data)
if (points.length === 0) {
  console.error('No junctions found; nothing written.')
  process.exit(1)
}
writeFileSync(out, JSON.stringify(pointsToGeoJson(points)) + '\n')
const streets = points.filter((p) => p.kind === 'street').length
console.log(`${points.length} decision points (${streets} street, ${points.length - streets} park path) -> ${out}`)
const lights = findTrafficLights(data)
const lightsOut = join(dirname(out), 'traffic_lights.geojson')
writeFileSync(lightsOut, JSON.stringify(lightsToGeoJson(lights)) + '\n')
console.log(`${lights.length} traffic lights -> ${lightsOut}`)
