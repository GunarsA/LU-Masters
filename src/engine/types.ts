import type { LatLon } from './geo.ts'
import type { Settings } from './settings.ts'

/** `street`: a junction involving a street. `path`: a fork between park paths only. */
export type PointKind = 'street' | 'path'

export interface DecisionPoint {
  lat: number
  lon: number
  kind: PointKind
}

export type Orientation = 'north' | 'heading'

/** G1: no map. G2: north-up map. G3: rotating map. */
export type Group = 'G1' | 'G2' | 'G3'
export type MapStyle = 'minimal' | 'landmarks' | 'detailed'

export interface Checkpoint {
  id: string
  lat: number
  lon: number
}

export interface CheckpointSet {
  /** `test`: made around the phone for trying the app out, stored only on that phone. */
  source: 'study' | 'test'
  /** The real locations have not been chosen yet. */
  placeholder: boolean
  start: { lat: number; lon: number }
  checkpoints: Checkpoint[]
}

/** Present only in walks made by participants. */
export interface StudyInfo {
  participant: string
  group: Group
  limitMin: number
  warningMin: number
  places: CheckpointSet
}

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
  /** `across`: a junction on the other side of the street, noticed but not a real choice. */
  | { type: 'mark'; t: number; across?: true }
  | { type: 'visibility'; t: number; visible: boolean }
  | { type: 'settings'; t: number; settings: Settings }
  | { type: 'switch'; t: number; orientation: Orientation; nearestM: number | null }
  | { type: 'camera'; t: number; lat: number; lon: number; zoom: number; follow: boolean }
  | { type: 'note'; t: number; text: string }
  | { type: 'style'; t: number; style: MapStyle }
  /** Arrival detected from the location. */
  | { type: 'arrive'; t: number; checkpoint: string; distanceM: number }
  /** "Esmu klāt" tapped. `checkpoint` is null if no unvisited one was near enough. */
  | { type: 'here'; t: number; checkpoint: string | null; distanceM: number | null }
  /** Recording went on after the app had been closed or reloaded. */
  | { type: 'resume'; t: number }
  | { type: 'finish'; t: number; by: 'participant' | 'researcher' }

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
  /** Traffic lights, one point per signal. Only for the analysis, and missing in older walks. */
  lights?: LatLon[]
  /** The next two are missing in walks recorded before version 1. */
  mapStyle?: MapStyle
  study?: StudyInfo
  /** Stopped before the time warning with places left to visit. `endedAt` says when. */
  endedEarly?: boolean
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
