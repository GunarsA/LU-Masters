export type MapMode = 'north' | 'heading' | 'hybrid'

/**
 * distance: near a junction. slowdown: walking slowly anywhere (needs no map data).
 * both: walking slowly while near a junction.
 */
export type Trigger = 'distance' | 'slowdown' | 'both'

export interface Settings {
  mode: MapMode
  trigger: Trigger
  /** Switch to heading-up within this distance of a junction. */
  streetRadiusM: number
  pathRadiusM: number
  /** Switch back only this much further out than the trigger radius. */
  exitMarginM: number
  /** Also switch back this far after passing a junction. 0 turns it off. Missing in older walks. */
  passedM: number
  /** Minimum time between two switches. */
  minModeS: number
  /** Worse GPS fixes never cause a switch. */
  maxAccuracyM: number
  /** Above this speed the GPS direction of travel is used, below it the compass. */
  gpsHeadingMinSpeed: number
  slowSpeed: number
  slowForS: number
  compassSmoothingS: number
  /** Magnetic to true north, east positive. About 9° in Riga. */
  declinationDeg: number
}

export const DEFAULT_SETTINGS: Settings = {
  mode: 'north',
  trigger: 'distance',
  streetRadiusM: 25,
  pathRadiusM: 15,
  exitMarginM: 10,
  passedM: 12,
  minModeS: 5,
  maxAccuracyM: 25,
  gpsHeadingMinSpeed: 1,
  slowSpeed: 0.5,
  slowForS: 2,
  compassSmoothingS: 0.5,
  declinationDeg: 9,
}

export const NUMBER_SETTINGS = [
  ['streetRadiusM', 'Street junction radius (m)'],
  ['pathRadiusM', 'Park path radius (m)'],
  ['exitMarginM', 'Extra distance to switch back (m)'],
  ['passedM', 'Switch back after passing by (m), 0 = off'],
  ['minModeS', 'Minimum time between switches (s)'],
  ['maxAccuracyM', 'Ignore GPS worse than (m)'],
  ['gpsHeadingMinSpeed', 'Use GPS direction above (m/s)'],
  ['slowSpeed', 'Slow means below (m/s)'],
  ['slowForS', 'Slow for at least (s)'],
  ['compassSmoothingS', 'Compass smoothing (s)'],
  ['declinationDeg', 'Magnetic declination (°)'],
] as const satisfies readonly (readonly [keyof Settings, string])[]
