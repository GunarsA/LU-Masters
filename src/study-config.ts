import type { MapMode } from './engine/settings.ts'
import type { Group } from './engine/types.ts'

/** Everything about the study that may still change, in one place. */

/** What each group's map does. For plain heading-up in G3, change 'hybrid' to 'heading'. */
export const GROUP_MODE: Record<Group, MapMode> = { G1: 'north', G2: 'north', G3: 'hybrid' }

export const TIME_LIMIT_MIN = 30
/** The short limits are for trying the app out. */
export const TIME_LIMITS_MIN = [30, 10, 3]
/** The time warning comes this long before the end, or a third of the walk if that is shorter. */
export const WARNING_MIN = 5

/** Arrival is detected within this distance of a checkpoint. */
export const ARRIVE_M = 25
/** Worse fixes never count as an arrival. */
export const ARRIVE_MAX_ACCURACY_M = 25
/** "Esmu klāt" accepts the nearest unvisited checkpoint within this distance. */
export const HERE_M = 75

/** Prevents accidents only: the code is public. */
export const PIN = '2580'
export const CORNER_HOLD_MS = 2500
