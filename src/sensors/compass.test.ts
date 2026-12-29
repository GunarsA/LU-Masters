import { describe, expect, it } from 'vitest'
import { angleDiff } from '../engine/geo.ts'
import { screenHeading } from './compass.ts'

const android = (alpha: number, beta: number, gamma: number, screenAngle = 0) =>
  screenHeading({ alpha, beta, gamma, webkit: null, screenAngle })!
const near = (a: number, b: number) => expect(Math.abs(angleDiff(a, b))).toBeLessThan(0.01)

describe('screenHeading', () => {
  it('reads a flat Android phone (alpha runs anticlockwise)', () => {
    near(android(0, 0, 0), 0)
    near(android(90, 0, 0), 270)
    near(android(315, 0, 0), 45)
  })
  it('does not change when the phone is tilted towards the user or past upright', () => {
    for (const beta of [0, 30, 60, 89, 100]) near(android(270, beta, 0), 90)
  })
  it('corrects for a screen turned to landscape', () => {
    near(android(0, 0, 0, 90), 90)
    near(screenHeading({ alpha: null, beta: null, gamma: null, webkit: 350, screenAngle: 90 })!, 80)
  })
  it('gives nothing without data', () => {
    expect(screenHeading({ alpha: null, beta: null, gamma: null, webkit: null, screenAngle: 0 })).toBeNull()
  })
})
