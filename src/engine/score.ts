import { Engine } from './engine.ts'
import { distanceM, type LatLon } from './geo.ts'
import type { Settings } from './settings.ts'
import type { PointKind, WalkLog } from './types.ts'

/** A tap this long after switching back still counts as belonging to that heading-up stretch. */
const LATE_TAP_MS = 3000
const FLICKER_MS = 10_000
/** Longer gaps between fixes are not counted as walking time. */
const MAX_GAP_MS = 10_000

export interface MarkResult {
  t: number
  hit: boolean
  /** Seconds the map had been heading-up when the button was tapped. */
  leadS: number | null
  nearestKind: PointKind | null
  nearestM: number | null
}

export interface Score {
  marks: MarkResult[]
  hits: number
  /** Hits to expect if the button had been tapped at random moments. */
  chanceHits: number
  /** Junctions tapped as being across the street. They count neither as hits nor as misses. */
  across: MarkResult[]
  switchesToHeading: number
  /** Heading-up stretches without any tap, and those with only "across the street" taps. */
  falseSwitches: number
  acrossSwitches: number
  flickers: number
  headingShare: number
  medianAccuracyM: number | null
  /** Time the app was hidden or closed, so nothing could be recorded. */
  hiddenS: number
  /** Long gaps between fixes while the app was open. Normal when standing still. */
  longGaps: number
  longGapS: number
}

/** Replays a walk in hybrid mode and compares the switches with the tapped decision points. */
export function scoreWalk(log: WalkLog, settings: Settings): Score {
  const engine = new Engine({ ...settings, mode: 'hybrid' }, log.session.points)
  const marks: MarkResult[] = []
  const across: MarkResult[] = []
  const stretches: { from: number; to: number | null }[] = []
  const switchTimes: number[] = []
  const accuracies: number[] = []
  let orientation = engine.state.orientation
  let lastFix: number | null = null
  let headingMs = 0
  let totalMs = 0
  let longGaps = 0
  let longGapMs = 0
  let hiddenMs = 0
  let hiddenFrom: number | null = null
  let hiddenSinceFix = false
  let lastT: number | null = null

  for (const s of log.samples) {
    // Closing the app may leave no "hidden" sample, so a resume counts from the last sample.
    if (s.type === 'resume') hiddenFrom ??= lastT
    lastT = s.t
    if (s.type === 'visibility' && !s.visible) hiddenFrom ??= s.t
    else if ((s.type === 'visibility' || s.type === 'resume') && hiddenFrom !== null) {
      hiddenMs += s.t - hiddenFrom
      hiddenFrom = null
      hiddenSinceFix = true
    }
    if (s.type === 'mark') {
      const open = stretches.at(-1)
      const hit = orientation === 'heading'
      ;(s.across ? across : marks).push({
        t: s.t,
        hit,
        leadS: hit && open ? (s.t - open.from) / 1000 : null,
        nearestKind: engine.state.nearest?.kind ?? null,
        nearestM: engine.state.nearestM,
      })
      continue
    }
    if (s.type === 'gps') {
      accuracies.push(s.acc)
      if (lastFix !== null) {
        const dt = s.t - lastFix
        if (dt > MAX_GAP_MS) {
          if (!hiddenSinceFix) {
            longGaps++
            longGapMs += dt
          }
        } else {
          totalMs += dt
          if (orientation === 'heading') headingMs += dt
        }
      }
      lastFix = s.t
      hiddenSinceFix = false
    }
    const next = engine.push(s).orientation
    if (next !== orientation) {
      switchTimes.push(s.t)
      if (next === 'heading') stretches.push({ from: s.t, to: null })
      else stretches.at(-1)!.to = s.t
      orientation = next
    }
  }

  const without = (taps: MarkResult[]) =>
    stretches.filter(({ from, to }) => !taps.some((m) => m.t >= from && (to === null || m.t <= to + LATE_TAP_MS))).length
  const falseSwitches = without([...marks, ...across])
  const headingShare = totalMs ? headingMs / totalMs : 0
  accuracies.sort((a, b) => a - b)
  return {
    marks,
    hits: marks.filter((m) => m.hit).length,
    chanceHits: headingShare * marks.length,
    across,
    switchesToHeading: stretches.length,
    falseSwitches,
    acrossSwitches: without(marks) - falseSwitches,
    flickers: switchTimes.filter((t, i) => i > 0 && t - switchTimes[i - 1]! < FLICKER_MS).length,
    headingShare,
    medianAccuracyM: accuracies.length ? accuracies[Math.floor(accuracies.length / 2)]! : null,
    hiddenS: hiddenMs / 1000,
    longGaps,
    longGapS: longGapMs / 1000,
  }
}

const STOP_SPEED = 0.8
const MIN_STOP_MS = 5000
/** A shorter burst of speed, often only GPS noise, does not end a stop. Moving this far does. */
const SAME_STOP_MS = 3000
const SAME_STOP_M = 15
export const LIGHT_M = 20

export interface Stop {
  t: number
  durationS: number
  /** Distances from the closest position during the stop. */
  junctionM: number | null
  lightM: number | null
}

/** Places where the walker stood still or barely moved. Near a light they may only have been waiting. */
export function findStops(log: WalkLog, lights: LatLon[] = log.session.lights ?? []): Stop[] {
  const found: { from: number; to: number; at: LatLon[] }[] = []
  let current: (typeof found)[number] | null = null
  let movingSince: number | null = null
  for (const s of log.samples) {
    if (s.type !== 'gps' || s.speed === null) continue
    if (current && distanceM(current.at.at(-1)!, s) > SAME_STOP_M) current = null
    if (s.speed < STOP_SPEED) {
      if (!current) found.push((current = { from: s.t, to: s.t, at: [] }))
      current.to = s.t
      current.at.push(s)
      movingSince = null
    } else if (current) {
      // Phones may send nothing while standing still, so the stop lasts until the first moving fix.
      if (movingSince === null) current.to = movingSince = s.t
      if (s.t - movingSince > SAME_STOP_MS) current = null
    }
  }
  const closest = (at: LatLon[], places: LatLon[]) =>
    places.length ? Math.min(...places.flatMap((p) => at.map((a) => distanceM(a, p)))) : null
  return found
    .filter((s) => s.to - s.from >= MIN_STOP_MS)
    .map((s) => ({
      t: s.from,
      durationS: (s.to - s.from) / 1000,
      junctionM: closest(s.at, log.session.points),
      lightM: closest(s.at, lights),
    }))
}
