import { Engine } from './engine.ts'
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
  switchesToHeading: number
  falseSwitches: number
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
      marks.push({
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

  const falseSwitches = stretches.filter(
    ({ from, to }) => !marks.some((m) => m.t >= from && (to === null || m.t <= to + LATE_TAP_MS)),
  ).length
  accuracies.sort((a, b) => a - b)
  return {
    marks,
    hits: marks.filter((m) => m.hit).length,
    switchesToHeading: stretches.length,
    falseSwitches,
    flickers: switchTimes.filter((t, i) => i > 0 && t - switchTimes[i - 1]! < FLICKER_MS).length,
    headingShare: totalMs ? headingMs / totalMs : 0,
    medianAccuracyM: accuracies.length ? accuracies[Math.floor(accuracies.length / 2)]! : null,
    hiddenS: hiddenMs / 1000,
    longGaps,
    longGapS: longGapMs / 1000,
  }
}
