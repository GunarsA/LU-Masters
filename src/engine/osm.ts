import { distanceM, type LatLon } from './geo.ts'
import type { DecisionPoint } from './types.ts'

export interface Bbox {
  south: number
  west: number
  north: number
  east: number
}

interface OsmWay {
  type: 'way'
  id: number
  tags?: Record<string, string>
  nodes: number[]
  geometry: LatLon[]
}
interface OsmRelation {
  type: 'relation'
  id: number
  tags?: Record<string, string>
  members: { type: string; role: string; geometry?: (LatLon | null)[] }[]
}
export interface OsmData {
  elements: (OsmWay | OsmRelation)[]
}

const STREETS = new Set(
  ['trunk', 'primary', 'secondary', 'tertiary']
    .flatMap((c) => [c, `${c}_link`])
    .concat('unclassified', 'residential', 'living_street', 'pedestrian'),
)
const WALKWAYS = new Set(['footway', 'path', 'steps', 'cycleway', 'track', 'pedestrian'])
/** Parts of a street rather than routes of their own. */
const STREET_FURNITURE = new Set(['sidewalk', 'crossing', 'traffic_island', 'access_aisle', 'link'])

const ENDPOINTS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter']

export async function fetchOsm(b: Bbox, headers: Record<string, string> = {}): Promise<OsmData> {
  const box = `(${b.south},${b.west},${b.north},${b.east})`
  const query =
    `[out:json][timeout:25];(way["highway"]${box};way["leisure"="park"]${box};` +
    `relation["leisure"="park"]${box};);out body geom;`
  let problem = 'no answer'
  for (const url of ENDPOINTS) {
    try {
      const res = await fetch(url, {
        method: 'POST',
        body: new URLSearchParams({ data: query }),
        headers,
        signal: AbortSignal.timeout(30_000),
      })
      if (res.ok) return (await res.json()) as OsmData
      problem = `HTTP ${res.status}`
    } catch (e) {
      problem = e instanceof Error ? e.message : String(e)
    }
  }
  throw new Error(`OpenStreetMap server problem: ${problem}`)
}

type Segment = [LatLon, LatLon]

function pairs<T>(items: T[]): [T, T][] {
  return items.slice(1).map((b, i) => [items[i]!, b])
}

/** Boundary segments per park. Counting crossings needs no ring stitching, so relations are easy. */
function parkOutlines(data: OsmData): Segment[][] {
  const parks: Segment[][] = []
  for (const e of data.elements) {
    if (e.tags?.leisure !== 'park') continue
    if (e.type === 'way') parks.push(pairs(e.geometry))
    else {
      parks.push(
        e.members.flatMap((m) =>
          pairs(m.geometry ?? []).filter((s): s is Segment => s[0] !== null && s[1] !== null),
        ),
      )
    }
  }
  return parks
}

function inside(p: LatLon, outline: Segment[]): boolean {
  let odd = false
  for (const [a, b] of outline) {
    if (a.lat > p.lat !== b.lat > p.lat && p.lon < a.lon + ((p.lat - a.lat) / (b.lat - a.lat)) * (b.lon - a.lon)) {
      odd = !odd
    }
  }
  return odd
}

/**
 * Real decision points: where streets meet, where park paths fork, and where a park path
 * reaches the pavement or street outside. Pavements, crossings, car parks, driveways and
 * courtyard paths are left out.
 */
export function findDecisionPoints(data: OsmData, mergeM = 20): DecisionPoint[] {
  const parks = parkOutlines(data)
  const inPark = (p: LatLon) => parks.some((o) => inside(p, o))

  const at = new Map<number, LatLon>()
  const routes = new Map<number, Set<number>>() // streets and park paths
  const all = new Map<number, Set<number>>() // the same plus pavements
  const onStreet = new Set<number>()
  const onPath = new Set<number>()
  const link = (g: Map<number, Set<number>>, a: number, b: number) => {
    for (const [x, y] of [[a, b], [b, a]] as const) {
      let s = g.get(x)
      if (!s) g.set(x, (s = new Set()))
      s.add(y)
    }
  }

  for (const w of data.elements) {
    if (w.type !== 'way' || !w.tags?.highway || w.tags.area === 'yes') continue
    const { highway, footway } = w.tags
    const furniture = STREET_FURNITURE.has(footway ?? '')
    const isStreet = STREETS.has(highway)
    const isPath =
      !isStreet && !furniture && WALKWAYS.has(highway) && w.geometry.filter(inPark).length * 2 >= w.geometry.length
    if (!isStreet && !isPath && footway !== 'sidewalk') continue

    w.nodes.forEach((id, i) => {
      at.set(id, w.geometry[i]!)
      if (isStreet) onStreet.add(id)
      if (isPath) onPath.add(id)
    })
    for (const [a, b] of pairs(w.nodes)) {
      link(all, a, b)
      if (isStreet || isPath) link(routes, a, b)
    }
  }

  const found: DecisionPoint[] = []
  for (const [id, p] of at) {
    const fork = (routes.get(id)?.size ?? 0) >= 3
    const parkEntrance = onPath.has(id) && (all.get(id)?.size ?? 0) >= 3
    if (fork || parkEntrance) found.push({ ...p, kind: onStreet.has(id) ? 'street' : 'path' })
  }
  return merge(found, mergeM)
}

/** One real junction is often several map nodes, for example on a dual carriageway. */
function merge(points: DecisionPoint[], mergeM: number): DecisionPoint[] {
  const groups: { centre: DecisionPoint; n: number }[] = []
  for (const p of [...points].sort((a, b) => a.lat - b.lat || a.lon - b.lon)) {
    let best: (typeof groups)[number] | null = null
    let bestM = mergeM
    for (const g of groups) {
      const d = distanceM(g.centre, p)
      if (d < bestM) {
        best = g
        bestM = d
      }
    }
    if (!best) {
      groups.push({ centre: p, n: 1 })
      continue
    }
    const { centre, n } = best
    best.centre = {
      lat: (centre.lat * n + p.lat) / (n + 1),
      lon: (centre.lon * n + p.lon) / (n + 1),
      kind: centre.kind === 'street' || p.kind === 'street' ? 'street' : 'path',
    }
    best.n++
  }
  const round = (x: number) => Math.round(x * 1e6) / 1e6
  return groups.map(({ centre: c }) => ({ lat: round(c.lat), lon: round(c.lon), kind: c.kind }))
}

export type PointsGeoJson = GeoJSON.FeatureCollection<GeoJSON.Point, { kind: DecisionPoint['kind'] }>

export function pointsToGeoJson(points: DecisionPoint[]): PointsGeoJson {
  return {
    type: 'FeatureCollection',
    features: points.map((p) => ({
      type: 'Feature',
      properties: { kind: p.kind },
      geometry: { type: 'Point', coordinates: [p.lon, p.lat] },
    })),
  }
}

export function pointsFromGeoJson(g: PointsGeoJson): DecisionPoint[] {
  return g.features.map((f) => ({
    lon: f.geometry.coordinates[0]!,
    lat: f.geometry.coordinates[1]!,
    kind: f.properties.kind === 'path' ? 'path' : 'street',
  }))
}
