import { angleDiff, distanceM, HeadingFilter, norm360 } from './geo.ts'
import type { Settings } from './settings.ts'
import type { DecisionPoint, Orientation, Sample } from './types.ts'

const GPS_HEADING_MAX_AGE_MS = 5000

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
  /** Metres outside the nearest trigger circle, negative when inside. */
  private outsideM = Infinity

  constructor(settings: Settings, points: DecisionPoint[]) {
    this.settings = settings
    this.points = points
    this.applyMode()
  }

  setSettings(settings: Settings): void {
    this.settings = settings
    this.applyMode()
  }

  setPoints(points: DecisionPoint[]): void {
    this.points = points
    if (this.state.lat !== null && this.state.lon !== null) this.locate(this.state.lat, this.state.lon)
  }

  push(s: Sample): EngineState {
    if (s.type === 'gps') this.onGps(s)
    else if (s.type === 'compass') this.onCompass(s)
    else return this.state
    this.updateHeading(s.t)
    return this.state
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
    if (this.settings.mode === 'hybrid' && !this.state.poorGps) this.updateHybrid(s.t)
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
    this.outsideM = Infinity
    for (const p of this.points) {
      const d = distanceM({ lat, lon }, p)
      if (d < nearestM) {
        nearestM = d
        nearest = p
      }
      const radius = p.kind === 'street' ? this.settings.streetRadiusM : this.settings.pathRadiusM
      this.outsideM = Math.min(this.outsideM, d - radius)
    }
    this.state = { ...this.state, nearest, nearestM: nearest ? nearestM : null }
  }

  private updateHybrid(t: number): void {
    if (t - this.lastSwitchT < this.settings.minModeS * 1000) return
    const { slow, speed, orientation } = this.state
    const walking = speed !== null && speed >= this.settings.gpsHeadingMinSpeed
    const inside = this.outsideM <= 0
    const left = this.outsideM >= this.settings.exitMarginM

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
