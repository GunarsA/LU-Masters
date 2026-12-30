import { expect, it } from 'vitest'
import { scoreWalk } from './score.ts'
import { DEFAULT_SETTINGS } from './settings.ts'
import { parseWalkLog, type DecisionPoint, type Sample, type WalkLog } from './types.ts'

const pt = (north: number): DecisionPoint => ({ lat: 56.96 + north / 111_320, lon: 24.11, kind: 'street' })

/** Straight walk north at 1.4 m/s for 300 m, one fix a second, tapping at the given metres. */
function walk(points: DecisionPoint[], tapsAtM: number[]): WalkLog {
  const samples: Sample[] = []
  for (let s = 0; s * 1.4 <= 300; s++) {
    const m = s * 1.4
    samples.push({
      type: 'gps', t: s * 1000, fixT: s * 1000, lat: 56.96 + m / 111_320, lon: 24.11, acc: 5, heading: 0, speed: 1.4,
    })
    for (const tap of tapsAtM) if (tap >= m && tap < m + 1.4) samples.push({ type: 'mark', t: s * 1000 + 500 })
  }
  return {
    format: 'map-study-log', version: 1, samples,
    session: {
      id: 'x', startedAt: 0, endedAt: null, appVersion: 't', userAgent: '', screen: '',
      settings: DEFAULT_SETTINGS, points, pointsSource: 'test',
    },
  }
}

it('counts hits, misses and false switches', () => {
  // Known junctions at 100 and 200 m; the walker found real choices at 100 and 280 m.
  const s = scoreWalk(walk([pt(100), pt(200)], [100, 280]), DEFAULT_SETTINGS)
  expect(s).toMatchObject({ hits: 1, switchesToHeading: 2, falseSwitches: 1, flickers: 0 })
  expect(s.marks.map((m) => m.hit)).toEqual([true, false])
  expect(s.marks[0]!.leadS).toBeGreaterThan(10)
  expect(s.headingShare).toBeCloseTo(0.4, 1) // 2 x (25 m before + 35 m after) of 300 m
})

it('reacts to different settings on the same walk', () => {
  const log = walk([pt(100), pt(200)], [100])
  expect(scoreWalk(log, { ...DEFAULT_SETTINGS, streetRadiusM: 60 }).switchesToHeading).toBe(1)
})

it('counts only a hidden or closed app as missing data', () => {
  const log = walk([], [])
  const gps = log.samples.filter((s) => s.type === 'gps')
  const from = (t: number) => gps.filter((s) => s.t >= t)
  log.samples = [
    ...gps.slice(0, 11), // to 10 s, then a 15 s gap standing still
    ...from(25_000).filter((s) => s.t <= 40_000),
    { type: 'visibility', t: 40_500, visible: false },
    { type: 'visibility', t: 60_500, visible: true },
    ...from(61_000).filter((s) => s.t <= 80_000), // closed without warning, back 30 s later
    { type: 'resume', t: 110_000 },
    ...from(111_000),
  ]
  expect(scoreWalk(log, DEFAULT_SETTINGS)).toMatchObject({ hiddenS: 50, longGaps: 1, longGapS: 15 })
})

it('rejects files that are not walk logs', () => {
  expect(() => parseWalkLog('nope')).toThrow('not valid JSON')
  expect(() => parseWalkLog('{"a":1}')).toThrow('not a walk log')
  expect(parseWalkLog(JSON.stringify(walk([], []))).samples.length).toBeGreaterThan(100)
})
