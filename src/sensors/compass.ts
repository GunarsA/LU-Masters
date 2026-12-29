import { norm360 } from '../engine/geo.ts'
import type { Sample } from '../engine/types.ts'

type CompassSample = Extract<Sample, { type: 'compass' }>
type RawCompass = CompassSample['raw']

/** iPhone-only additions to the standard event. */
interface OrientationEvent extends DeviceOrientationEvent {
  webkitCompassHeading?: number
  webkitCompassAccuracy?: number
}

const MIN_INTERVAL_MS = 100

/**
 * Magnetic direction the top of the screen points at, or null if it cannot be told.
 * iPhone reports a heading for the top edge of the phone. Android reports three rotation angles;
 * using both the screen's "up" and "into the screen" directions keeps the result correct whether
 * the phone is held flat or upright.
 */
export function screenHeading(raw: RawCompass): number | null {
  if (raw.webkit !== null) return norm360(raw.webkit + raw.screenAngle)
  if (raw.alpha === null || raw.beta === null || raw.gamma === null) return null
  const r = Math.PI / 180
  const [ca, sa] = [Math.cos(raw.alpha * r), Math.sin(raw.alpha * r)]
  const [cb, sb] = [Math.cos(raw.beta * r), Math.sin(raw.beta * r)]
  const [cg, sg] = [Math.cos(raw.gamma * r), Math.sin(raw.gamma * r)]
  const [cs, ss] = [Math.cos(raw.screenAngle * r), Math.sin(raw.screenAngle * r)]
  // East and north parts of the device axes, from R = Rz(alpha) Rx(beta) Ry(gamma).
  const x = [ca * cg - sa * sb * sg, sa * cg + ca * sb * sg] as const
  const y = [-sa * cb, ca * cb] as const
  const z = [ca * sg + sa * sb * cg, sa * sg - ca * sb * cg] as const
  const east = ss * x[0] + cs * y[0] - z[0]
  const north = ss * x[1] + cs * y[1] - z[1]
  if (Math.hypot(east, north) < 1e-6) return null
  return norm360(Math.atan2(east, north) / r)
}

/** Must be called from a tap: iPhone shows its permission question only then. */
export async function requestCompass(): Promise<boolean> {
  if (typeof DeviceOrientationEvent === 'undefined') return false
  const ask = (DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<string> }).requestPermission
  if (!ask) return true
  try {
    return (await ask.call(DeviceOrientationEvent)) === 'granted'
  } catch {
    return false
  }
}

export function startCompass(onSample: (s: CompassSample) => void): () => void {
  // Android's plain event has no fixed north, so the "absolute" one is needed there.
  const name = 'ondeviceorientationabsolute' in window ? 'deviceorientationabsolute' : 'deviceorientation'
  let last = 0
  const listener = (ev: Event) => {
    const e = ev as OrientationEvent
    const t = Date.now()
    if (t - last < MIN_INTERVAL_MS) return
    const webkit = e.webkitCompassHeading ?? null
    const acc = e.webkitCompassAccuracy ?? null
    if (webkit === null && !e.absolute) return
    if (acc !== null && acc < 0) return // iPhone: compass not calibrated
    const raw = {
      alpha: e.alpha,
      beta: e.beta,
      gamma: e.gamma,
      webkit,
      screenAngle: screen.orientation?.angle ?? 0,
    }
    const heading = screenHeading(raw)
    if (heading === null) return
    last = t
    onSample({ type: 'compass', t, heading, acc, raw })
  }
  window.addEventListener(name, listener)
  return () => window.removeEventListener(name, listener)
}
