import { ARRIVE_M, ARRIVE_MAX_ACCURACY_M, HERE_M, WARNING_MIN } from '../study-config.ts'
import { distanceM, pointAt, type LatLon } from './geo.ts'
import type { Checkpoint, CheckpointSet, Sample, StudyInfo } from './types.ts'

type ArriveSample = Extract<Sample, { type: 'arrive' }>
type HereSample = Extract<Sample, { type: 'here' }>

export interface WalkClock {
  leftMs: number
  phase: 'walking' | 'warning' | 'over'
}

export const warningFor = (limitMin: number) => Math.min(WARNING_MIN, limitMin / 3)

/** The checkpoint a sample marks as visited, if any. */
export function visitedBy(s: Sample): string | null {
  return s.type === 'arrive' || s.type === 'here' ? s.checkpoint : null
}

/**
 * Checkpoints and time of one participant's walk. Like the engine it never reads the clock or the
 * browser, so pushing the saved samples again restores a walk after the app was closed.
 */
export class StudyWalk {
  readonly study: StudyInfo
  readonly startedAt: number
  readonly visited = new Set<string>()
  private fix: LatLon | null = null

  constructor(study: StudyInfo, startedAt: number) {
    this.study = study
    this.startedAt = startedAt
  }

  get total(): number {
    return this.study.places.checkpoints.length
  }

  /** Returns the arrival a fix causes, which the caller adds to the log. */
  push(s: Sample): ArriveSample | null {
    const known = visitedBy(s)
    if (known !== null) this.visited.add(known)
    if (s.type !== 'gps') return null
    this.fix = { lat: s.lat, lon: s.lon }
    if (s.acc > ARRIVE_MAX_ACCURACY_M) return null
    const near = this.nearest()
    if (!near || near.distanceM > ARRIVE_M) return null
    this.visited.add(near.id)
    return { type: 'arrive', t: s.t, checkpoint: near.id, distanceM: near.distanceM }
  }

  /** "Esmu klāt": the backup for when the location is off. */
  here(t: number): HereSample {
    const near = this.nearest()
    const checkpoint = near && near.distanceM <= HERE_M ? near.id : null
    if (checkpoint !== null) this.visited.add(checkpoint)
    return { type: 'here', t, checkpoint, distanceM: near?.distanceM ?? null }
  }

  clock(now: number): WalkClock {
    const leftMs = Math.max(0, this.startedAt + this.study.limitMin * 60_000 - now)
    const phase = leftMs === 0 ? 'over' : leftMs <= this.study.warningMin * 60_000 ? 'warning' : 'walking'
    return { leftMs, phase }
  }

  get allVisited(): boolean {
    return this.total > 0 && this.visited.size >= this.total
  }

  canFinish(now: number): boolean {
    return this.allVisited || this.clock(now).phase !== 'walking'
  }

  private nearest(): { id: string; distanceM: number } | null {
    let best: { id: string; distanceM: number } | null = null
    if (!this.fix) return null
    for (const c of this.study.places.checkpoints) {
      if (this.visited.has(c.id)) continue
      const d = distanceM(this.fix, c)
      if (!best || d < best.distanceM) best = { id: c.id, distanceM: d }
    }
    return best
  }
}

export type CheckpointGeoJson = GeoJSON.FeatureCollection<
  GeoJSON.Point,
  { id: string; placeholder?: boolean }
>

/** The point with the id "start" is where the walk begins and ends. */
export function checkpointsFromGeoJson(g: CheckpointGeoJson): CheckpointSet {
  const all: Checkpoint[] = g.features.map((f) => ({
    id: f.properties.id,
    lon: f.geometry.coordinates[0]!,
    lat: f.geometry.coordinates[1]!,
  }))
  const start = all.find((c) => c.id === 'start')
  if (!start) throw new Error('The checkpoint file has no start point.')
  if (new Set(all.map((c) => c.id)).size !== all.length) throw new Error('Two checkpoints share an id.')
  return {
    source: 'study',
    placeholder: g.features.some((f) => f.properties.placeholder === true),
    start: { lat: start.lat, lon: start.lon },
    checkpoints: all.filter((c) => c !== start),
  }
}

/** Five places in different directions about 200 m away, moved to a nearby junction where one is known. */
export function testCheckpoints(here: LatLon, junctions: LatLon[]): CheckpointSet {
  const checkpoints = [0, 1, 2, 3, 4].map((i) => {
    let place = pointAt(here, i * 72 + 36, 200)
    let bestM = 80
    const target = place
    for (const j of junctions) {
      const d = distanceM(target, j)
      if (d < bestM) {
        bestM = d
        place = j
      }
    }
    return { id: `test-${i + 1}`, lat: place.lat, lon: place.lon }
  })
  return { source: 'test', placeholder: false, start: { lat: here.lat, lon: here.lon }, checkpoints }
}
