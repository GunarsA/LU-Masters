import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { distanceM, pointAt } from './geo.ts'
import { checkpointsFromGeoJson, StudyWalk, testCheckpoints, warningFor } from './study.ts'
import type { Sample, StudyInfo } from './types.ts'

const START = { lat: 56.96, lon: 24.11 }
const A = { id: 'a', ...pointAt(START, 0, 200) }
const B = { id: 'b', ...pointAt(START, 90, 300) }
const MIN = 60_000

const study = (over: Partial<StudyInfo> = {}): StudyInfo => ({
  participant: '07', group: 'G2', limitMin: 30, warningMin: 5,
  places: { source: 'study', placeholder: false, start: START, checkpoints: [A, B] }, ...over,
})
const fix = (t: number, bearing: number, m: number, acc = 5): Sample => ({
  type: 'gps', t, fixT: t, ...pointAt(START, bearing, m), acc, heading: null, speed: null,
})

describe('arrival', () => {
  it('is detected once, in any order, within 25 m', () => {
    const w = new StudyWalk(study(), 0)
    expect(w.push(fix(1000, 90, 270))).toBeNull()
    expect(w.push(fix(2000, 90, 280))).toMatchObject({ type: 'arrive', checkpoint: 'b', t: 2000 })
    expect(w.push(fix(3000, 90, 300))).toBeNull()
    expect([...w.visited]).toEqual(['b'])
  })
  it('ignores inaccurate fixes, which the button can still use', () => {
    const w = new StudyWalk(study(), 0)
    expect(w.push(fix(1000, 0, 200, 60))).toBeNull()
    expect(w.here(2000)).toMatchObject({ checkpoint: 'a' })
    expect(w.visited.has('a')).toBe(true)
  })
  it('refuses the button far from any checkpoint or without a location, but reports the tap', () => {
    const w = new StudyWalk(study(), 0)
    expect(w.here(500)).toEqual({ type: 'here', t: 500, checkpoint: null, distanceM: null })
    w.push(fix(1000, 0, 100))
    const tap = w.here(2000)
    expect(tap.checkpoint).toBeNull()
    expect(tap.distanceM).toBeCloseTo(100, 0)
  })
})

describe('time', () => {
  it('follows the clock and warns before the end', () => {
    const w = new StudyWalk(study(), 0)
    expect(w.clock(10 * MIN)).toEqual({ leftMs: 20 * MIN, phase: 'walking' })
    expect(w.clock(25 * MIN).phase).toBe('warning')
    expect(w.clock(31 * MIN)).toEqual({ leftMs: 0, phase: 'over' })
    expect(warningFor(30)).toBe(5)
    expect(warningFor(3)).toBe(1)
  })
  it('allows finishing at the warning or once everything is visited', () => {
    const w = new StudyWalk(study(), 0)
    expect(w.canFinish(MIN)).toBe(false)
    expect(w.canFinish(25 * MIN)).toBe(true)
    w.push(fix(1000, 0, 200))
    w.push(fix(2000, 90, 300))
    expect(w.canFinish(MIN)).toBe(true)
  })
  it('never lets a walk without checkpoints finish early', () => {
    const w = new StudyWalk(study({ group: 'G1', places: { ...study().places, checkpoints: [] } }), 0)
    expect(w.canFinish(MIN)).toBe(false)
    expect(w.canFinish(26 * MIN)).toBe(true)
  })
})

it('restores a walk from its saved samples', () => {
  const w = new StudyWalk(study(), 0)
  const log: Sample[] = []
  for (const s of [fix(1000, 0, 150), fix(2000, 0, 190), fix(3000, 90, 240)]) {
    log.push(s)
    const arrival = w.push(s)
    if (arrival) log.push(arrival)
  }
  log.push(w.here(4000))
  const again = new StudyWalk(study(), 0)
  log.forEach((s) => again.push(s))
  expect([...again.visited]).toEqual([...w.visited])
  expect(again.visited.size).toBe(2)
})

describe('checkpoint sets', () => {
  it('reads the file in the repository', () => {
    const set = checkpointsFromGeoJson(JSON.parse(readFileSync('public/data/checkpoints.geojson', 'utf8')))
    expect(set.checkpoints).toHaveLength(5)
    // Closer than this, "Esmu klāt" could mark the wrong one.
    const all = set.checkpoints
    for (const a of all) for (const b of all) if (a !== b) expect(distanceM(a, b)).toBeGreaterThan(150)
  })
  it('spreads test checkpoints around the phone and prefers junctions', () => {
    const junction = pointAt(START, 40, 210)
    const { checkpoints } = testCheckpoints(START, [junction])
    expect(checkpoints).toHaveLength(5)
    expect(checkpoints[0]).toMatchObject(junction)
    for (const c of checkpoints) expect(distanceM(START, c)).toBeLessThan(290)
  })
})
