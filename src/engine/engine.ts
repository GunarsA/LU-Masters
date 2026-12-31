import { angleDiff, distanceM, HeadingFilter, type LatLon, norm360 } from './geo.ts'
import type { Settings } from './settings.ts'
import type { DecisionPoint, Orientation, Sample } from './types.ts'

const GPS_HEADING_MAX_AGE_MS = 5000
/** How long after a return to the app positions from before it may still arrive. */
const RETURN_MS = 5000

export interface EngineState {
  t: number
  lat: number | null
  lon: number | null
  accuracy: number | null
  speed: number | null
  gpsHeading: number | null
  /** Compass values are true north, after the declination correction. */
  compassRaw: number | null
  compassSmoothed: number | null
  heading: number | null
  headingSource: 'gps' | 'compass' | 'none'
  nearest: DecisionPoint | null
  nearestM: number | null
  /** Fix was too inaccurate to be used for switching. */
  poorGps: boolean
  slow: boolean
  orientation: Orientation
  switches: number
}

const INITIAL: EngineState = {
  t: 0,
  lat: null,
  lon: null,
  accuracy: null,
  speed: null,
  gpsHeading: null,
  compassRaw: null,
  compassSmoothed: null,
  heading: null,
  headingSource: 'none',
  nearest: null,
  nearestM: null,
  poorGps: false,
  slow: false,
  orientation: 'north',
  switches: 0,
}

/**
 * Turns sensor samples into a heading and a map orientation. It never reads the clock or the
 * browser: the same samples always give the same result, live or replayed.
 */
export class Engine {
  state: EngineState = INITIAL
  private settings: Settings
  private points: DecisionPoint[]
  private readonly compass = new HeadingFilter()
  private lastSwitchT = -Infinity
  private lastFixT = -Infinity
  private slowSince: number | null = null
  private returnedT = -Infinity
  /** Junctions being visited. `turnM` is the closest approach, or once passed the furthest distance since. */
  private readonly visits = new Map<DecisionPoint, { passed: boolean; turnM: number }>()

  constructor(settings: Settings, points: DecisionPoint[]) {
    this.settings = settings
    this.points = points
    this.applyMode()
  }

  setSettings(settings: Settings): void {
    this.settings = settings
    this.visits.clear()
    this.applyMode()
  }

  setPoints(points: DecisionPoint[]): void {
    this.points = points
    this.visits.clear()
    if (this.state.lat !== null && this.state.lon !== null) this.locate(this.state.lat, this.state.lon)
  }

  push(s: Sample): EngineState {
    if (s.type === 'gps') this.onGps(s)
    else if (s.type === 'compass') this.onCompass(s)
    else {
      if (s.type === 'resume' || (s.type === 'visibility' && s.visible)) this.onReturn(s.t)
      return this.state
    }
    this.updateHeading(s.t)
    return this.state
  }

  /** The walker may be anywhere by now, so what was known about junctions and the last switch is dropped. */
  private onReturn(t: number): void {
    this.returnedT = t
    this.lastSwitchT = -Infinity
    this.visits.clear()
  }

  private onGps(s: Extract<Sample, { type: 'gps' }>): void {
    const prev = this.state
    let speed = s.speed
    if (speed === null && prev.lat !== null && prev.lon !== null) {
      const dt = (s.t - this.lastFixT) / 1000
      if (dt > 0) speed = distanceM({ lat: prev.lat, lon: prev.lon }, s) / dt
    }
    this.lastFixT = s.t

    if (speed === null || speed >= this.settings.slowSpeed) this.slowSince = null
    else this.slowSince ??= s.t
    const slow = this.slowSince !== null && s.t - this.slowSince >= this.settings.slowForS * 1000

    this.state = {
      ...prev,
      t: s.t,
      lat: s.lat,
      lon: s.lon,
      accuracy: s.acc,
      speed,
      gpsHeading: s.heading,
      poorGps: s.acc > this.settings.maxAccuracyM,
      slow,
    }
    this.locate(s.lat, s.lon)
    // The phone first repeats old positions after a return. They must not turn the map.
    const old = s.t - this.returnedT < RETURN_MS && s.fixT < this.returnedT
    if (this.settings.mode === 'hybrid' && !this.state.poorGps && !old) this.updateHybrid(s)
  }

  private onCompass(s: Extract<Sample, { type: 'compass' }>): void {
    const trueHeading = norm360(s.heading + this.settings.declinationDeg)
    this.state = {
      ...this.state,
      t: s.t,
      compassRaw: trueHeading,
      compassSmoothed: this.compass.push(trueHeading, s.t, this.settings.compassSmoothingS),
    }
  }

  private updateHeading(t: number): void {
    const { speed, gpsHeading, compassSmoothed, heading } = this.state
    const moving = speed !== null && speed >= this.settings.gpsHeadingMinSpeed
    if (moving && gpsHeading !== null && t - this.lastFixT <= GPS_HEADING_MAX_AGE_MS) {
      this.state = { ...this.state, heading: gpsHeading, headingSource: 'gps' }
    } else if (compassSmoothed !== null) {
      this.state = { ...this.state, heading: compassSmoothed, headingSource: 'compass' }
    } else {
      // No compass on this device: keep the last known direction.
      this.state = { ...this.state, heading, headingSource: 'none' }
    }
  }

  private locate(lat: number, lon: number): void {
    let nearest: DecisionPoint | null = null
    let nearestM = Infinity
    for (const p of this.points) {
      const d = distanceM({ lat, lon }, p)
      if (d < nearestM) {
        nearestM = d
        nearest = p
      }
    }
    this.state = { ...this.state, nearest, nearestM: nearest ? nearestM : null }
  }

  /** `inside`: within the trigger radius of a junction not yet passed. `left`: done with all of them. */
  private visitJunctions(here: LatLon): { inside: boolean; left: boolean } {
    const { streetRadiusM, pathRadiusM, exitMarginM, passedM } = this.settings
    let inside = false
    let left = true
    for (const p of this.points) {
      const d = distanceM(here, p)
      const outsideM = d - (p.kind === 'street' ? streetRadiusM : pathRadiusM)
      if (outsideM >= exitMarginM && outsideM > 0) {
        this.visits.delete(p)
        continue
      }
      let visit = this.visits.get(p)
      if (!visit && outsideM <= 0) this.visits.set(p, (visit = { passed: false, turnM: d }))
      if (visit && passedM > 0) {
        visit.turnM = visit.passed ? Math.max(visit.turnM, d) : Math.min(visit.turnM, d)
        // Turning around and coming back counts as a new visit.
        if (Math.abs(d - visit.turnM) > passedM) {
          visit.passed = !visit.passed
          visit.turnM = d
        }
      }
      if (visit?.passed) continue
      left = false
      if (outsideM <= 0) inside = true
    }
    return { inside, left }
  }

  private updateHybrid({ t, lat, lon }: Extract<Sample, { type: 'gps' }>): void {
    // Before the time check, so nothing is missed while a mode is being held.
    const { inside, left } = this.visitJunctions({ lat, lon })
    if (t - this.lastSwitchT < this.settings.minModeS * 1000) return
    const { slow, speed, orientation } = this.state
    const walking = speed !== null && speed >= this.settings.gpsHeadingMinSpeed

    let enter: boolean
    let exit: boolean
    switch (this.settings.trigger) {
      case 'distance':
        enter = inside
        exit = left
        break
      case 'slowdown':
        enter = slow
        exit = walking
        break
      case 'both':
        enter = inside && slow
        exit = left
        break
    }
    if (orientation === 'north' ? enter : exit) {
      this.setOrientation(orientation === 'north' ? 'heading' : 'north')
      this.lastSwitchT = t
    }
  }

  private applyMode(): void {
    if (this.settings.mode === 'heading') this.setOrientation('heading')
    if (this.settings.mode === 'north') this.setOrientation('north')
  }

  private setOrientation(orientation: Orientation): void {
    if (orientation === this.state.orientation) return
    this.state = { ...this.state, orientation, switches: this.state.switches + 1 }
  }
}

/** Next map bearing on the way to the target, for smooth rotation independent of frame rate. */
export function easeBearing(current: number, target: number, dtS: number, tauS = 0.35): number {
  const diff = angleDiff(current, target)
  if (Math.abs(diff) < 0.1) return target
  return norm360(current + diff * (1 - Math.exp(-dtS / tauS)))
}
