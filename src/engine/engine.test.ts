import { describe, expect, it } from 'vitest'
import { easeBearing, Engine } from './engine.ts'
import { angleDiff, distanceM, HeadingFilter, pointAt, zoomToShow } from './geo.ts'
import { DEFAULT_SETTINGS, type Settings } from './settings.ts'
import type { DecisionPoint, Sample } from './types.ts'

const J: DecisionPoint = { lat: 56.96, lon: 24.11, kind: 'street' }
const hybrid = (over: Partial<Settings> = {}): Settings => ({ ...DEFAULT_SETTINGS, mode: 'hybrid', ...over })

/** GPS fix `north` metres north of the junction. */
function fix(tS: number, north: number, over: Partial<Extract<Sample, { type: 'gps' }>> = {}): Sample {
  return {
    type: 'gps', t: tS * 1000, fixT: tS * 1000, lat: J.lat + north / 111_320, lon: J.lon,
    acc: 5, heading: 180, speed: 1.4, ...over,
  }
}
function compass(tS: number, heading: number): Sample {
  return {
    type: 'compass', t: tS * 1000, heading, acc: null,
    raw: { alpha: null, beta: null, gamma: null, webkit: heading, screenAngle: 0 },
  }
}

describe('geometry', () => {
  it('measures distance and shortest turns', () => {
    expect(distanceM({ lat: 56.96, lon: 24.11 }, { lat: 56.961, lon: 24.11 })).toBeCloseTo(111.3, 0)
    expect(distanceM({ lat: 56.96, lon: 24.11 }, { lat: 56.96, lon: 24.111 })).toBeCloseTo(60.7, 0)
    expect(angleDiff(350, 10)).toBe(20)
    expect(angleDiff(10, 350)).toBe(-20)
  })
  it('zooms out just far enough to show every place', () => {
    // At zoom 15 one pixel is about 1.3 m in Riga.
    expect(zoomToShow(J, [pointAt(J, 0, 260), pointAt(J, 90, 50)], 200, 200)).toBeCloseTo(15, 1)
    expect(zoomToShow(J, [pointAt(J, 0, 520)], 200, 200)).toBeCloseTo(14, 1)
  })
  it('smooths across north without swinging through south', () => {
    const f = new HeadingFilter()
    f.push(359, 0, 0.5)
    const h = f.push(3, 100, 0.5)
    expect(h > 358 || h < 3).toBe(true)
  })
  it('rotates the map the short way round', () => {
    const next = easeBearing(350, 10, 0.1)
    expect(next > 350 || next < 10).toBe(true)
  })
})

describe('hybrid switching by distance', () => {
  it('switches at the radius and back only beyond the margin', () => {
    const e = new Engine(hybrid({ passedM: 0 }), [J])
    expect(e.push(fix(0, 40)).orientation).toBe('north')
    expect(e.push(fix(10, 24)).orientation).toBe('heading')
    expect(e.push(fix(20, -30)).orientation).toBe('heading')
    expect(e.push(fix(30, -36)).orientation).toBe('north')
  })
  it('keeps a mode for the minimum time', () => {
    const e = new Engine(hybrid(), [J])
    e.push(fix(0, 20))
    expect(e.push(fix(3, 60)).orientation).toBe('heading')
    expect(e.push(fix(5, 60)).orientation).toBe('north')
  })
  it('never switches on a poor fix', () => {
    const e = new Engine(hybrid(), [J])
    expect(e.push(fix(0, 0, { acc: 60 }))).toMatchObject({ orientation: 'north', poorGps: true })
    expect(e.push(fix(1, 0)).orientation).toBe('heading')
  })
  it('uses the smaller radius for park paths', () => {
    const e = new Engine(hybrid(), [{ ...J, kind: 'path' }])
    expect(e.push(fix(0, 20)).orientation).toBe('north')
    expect(e.push(fix(5, 14)).orientation).toBe('heading')
  })
  it('stays heading-up when the next junction starts before this one ends', () => {
    const next: DecisionPoint = { ...J, lat: J.lat - 55 / 111_320 }
    const e = new Engine(hybrid({ passedM: 0 }), [J, next])
    e.push(fix(0, 20))
    for (let i = 1; i <= 8; i++) expect(e.push(fix(i * 6, 20 - i * 9)).orientation).toBe('heading')
  })
  it('stays north-up without junction data', () => {
    expect(new Engine(hybrid(), []).push(fix(0, 0))).toMatchObject({ orientation: 'north', nearestM: null })
  })
})

describe('switching back after passing a junction', () => {
  it('switches back once the distance has grown by the setting', () => {
    const e = new Engine(hybrid({ passedM: 12 }), [J])
    e.push(fix(0, 20))
    expect(e.push(fix(10, 3)).orientation).toBe('heading')
    expect(e.push(fix(20, -11)).orientation).toBe('heading')
    expect(e.push(fix(22, -16)).orientation).toBe('north')
    expect(e.push(fix(40, -20)).orientation).toBe('north')
  })
  it('counts from the closest approach, also when the junction is across a wide street', () => {
    const e = new Engine(hybrid({ passedM: 12 }), [J])
    const side = 18 / 60_690
    const pass = (t: number, north: number) => e.push(fix(t, north, { lon: J.lon + side })).orientation
    expect(pass(0, 10)).toBe('heading')
    expect(pass(10, 0)).toBe('heading')
    expect(pass(20, -20)).toBe('heading') // 27 m away, 9 m more than at the closest point
    expect(pass(30, -26)).toBe('north')
  })
  it('turns again when the walker comes back', () => {
    const e = new Engine(hybrid({ passedM: 12 }), [J])
    for (const [t, m] of [[0, 20], [10, 0], [20, -20]] as const) e.push(fix(t, m))
    expect(e.state.orientation).toBe('north')
    expect(e.push(fix(30, -5)).orientation).toBe('heading')
  })
  it('stays heading-up while another junction is near', () => {
    const next: DecisionPoint = { ...J, lat: J.lat - 35 / 111_320 }
    const e = new Engine(hybrid({ passedM: 12 }), [J, next])
    for (const [t, m] of [[0, 20], [10, 0], [20, -14], [30, -30]] as const) {
      expect(e.push(fix(t, m)).orientation).toBe('heading')
    }
  })
  it('is off in walks recorded before the setting existed', () => {
    const { passedM: _, ...old } = hybrid()
    const e = new Engine(old as Settings, [J])
    e.push(fix(0, 0))
    expect(e.push(fix(10, -30)).orientation).toBe('heading')
  })
})

describe('returning to the app', () => {
  const back = (tS: number): Sample => ({ type: 'visibility', t: tS * 1000, visible: true })
  it('ignores positions from before the return', () => {
    const e = new Engine(hybrid(), [J])
    e.push(fix(0, 20))
    e.push(back(20))
    expect(e.push(fix(20.1, 80, { fixT: 10_000 })).orientation).toBe('heading')
    expect(e.push(fix(20.2, 5)).orientation).toBe('heading')
  })
  it('can switch at once, without the minimum time', () => {
    const e = new Engine(hybrid(), [J])
    e.push(fix(0, 20))
    e.push(back(2))
    expect(e.push(fix(3, 80)).orientation).toBe('north')
  })
})

describe('slowdown triggers', () => {
  const slow = { speed: 0.1 }
  it('slowdown works far from any junction', () => {
    const e = new Engine(hybrid({ trigger: 'slowdown' }), [])
    expect(e.push(fix(0, 500, slow)).orientation).toBe('north')
    expect(e.push(fix(2, 500, slow)).orientation).toBe('heading')
    expect(e.push(fix(10, 490)).orientation).toBe('north')
  })
  it('both needs slowing down near a junction', () => {
    const e = new Engine(hybrid({ trigger: 'both' }), [J])
    e.push(fix(0, 100, slow))
    expect(e.push(fix(3, 100, slow)).orientation).toBe('north')
    expect(e.push(fix(60, 10)).orientation).toBe('north')
    e.push(fix(61, 9, slow))
    expect(e.push(fix(64, 9, slow)).orientation).toBe('heading')
  })
  it('derives speed when the phone reports none', () => {
    const e = new Engine(hybrid(), [])
    e.push(fix(0, 100, { speed: null }))
    expect(e.push(fix(10, 86, { speed: null })).speed).toBeCloseTo(1.4, 1)
  })
})

describe('fixed modes', () => {
  it('ignore junctions', () => {
    expect(new Engine({ ...hybrid(), mode: 'north' }, [J]).push(fix(0, 0)).orientation).toBe('north')
    expect(new Engine({ ...hybrid(), mode: 'heading' }, [J]).push(fix(0, 500)).orientation).toBe('heading')
  })
})

describe('heading source', () => {
  it('uses GPS direction when walking and compass when standing', () => {
    const e = new Engine(hybrid({ declinationDeg: 9 }), [])
    e.push(compass(0, 81))
    expect(e.push(fix(0.1, 0))).toMatchObject({ headingSource: 'gps', heading: 180 })
    const still = e.push(fix(1, 0, { speed: 0, heading: null }))
    expect(still.headingSource).toBe('compass')
    expect(still.heading).toBeCloseTo(90, 5)
  })
  it('falls back to the compass when GPS stops', () => {
    const e = new Engine(hybrid({ declinationDeg: 0 }), [])
    e.push(fix(0, 0))
    expect(e.push(compass(1, 90)).headingSource).toBe('gps')
    expect(e.push(compass(7, 90)).headingSource).toBe('compass')
  })
})
