import type { Settings } from './settings.ts'

/** `street`: a junction involving a street. `path`: a fork between park paths only. */
export type PointKind = 'street' | 'path'

export interface DecisionPoint {
  lat: number
  lon: number
  kind: PointKind
}

export type Orientation = 'north' | 'heading'

/** Every sample has `t`, the phone's clock in ms when the app received it. */
export type Sample =
  | {
      type: 'gps'
      t: number
      /** Time the phone reported for the fix itself. */
      fixT: number
      lat: number
      lon: number
      acc: number
      heading: number | null
      speed: number | null
    }
  | {
      type: 'compass'
      t: number
      /** Magnetic direction of the top of the screen, before smoothing. */
      heading: number
      acc: number | null
      raw: {
        alpha: number | null
        beta: number | null
        gamma: number | null
        webkit: number | null
        screenAngle: number
      }
    }
  | { type: 'mark'; t: number }
  | { type: 'visibility'; t: number; visible: boolean }
  | { type: 'settings'; t: number; settings: Settings }
  | { type: 'switch'; t: number; orientation: Orientation; nearestM: number | null }
  | { type: 'camera'; t: number; lat: number; lon: number; zoom: number; follow: boolean }
  | { type: 'note'; t: number; text: string }

export interface SessionInfo {
  id: string
  startedAt: number
  endedAt: number | null
  appVersion: string
  userAgent: string
  screen: string
  settings: Settings
  points: DecisionPoint[]
  pointsSource: string
}

export interface WalkLog {
  format: 'map-study-log'
  version: 1
  session: SessionInfo
  samples: Sample[]
}

export function parseWalkLog(text: string): WalkLog {
  let log: WalkLog
  try {
    log = JSON.parse(text) as WalkLog
  } catch {
    throw new Error('This file is not valid JSON.')
  }
  if (log?.format !== 'map-study-log' || log.version !== 1 || !Array.isArray(log.samples) || !log.session) {
    throw new Error('This file is not a walk log exported from this app.')
  }
  return log
}
