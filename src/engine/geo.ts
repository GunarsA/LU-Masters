export interface LatLon {
  lat: number
  lon: number
}

const M_PER_DEG = 111_320
const rad = (deg: number) => (deg * Math.PI) / 180
const deg = (r: number) => (r * 180) / Math.PI

/** Flat-earth offset from a to b in metres. Accurate enough at city scale. */
function offset(a: LatLon, b: LatLon): { east: number; north: number } {
  return {
    east: (b.lon - a.lon) * M_PER_DEG * Math.cos(rad((a.lat + b.lat) / 2)),
    north: (b.lat - a.lat) * M_PER_DEG,
  }
}

export function distanceM(a: LatLon, b: LatLon): number {
  const { east, north } = offset(a, b)
  return Math.hypot(east, north)
}

export function norm360(d: number): number {
  return ((d % 360) + 360) % 360
}

/** Shortest signed turn from a to b, in (-180, 180]. */
export function angleDiff(a: number, b: number): number {
  const d = norm360(b - a)
  return d > 180 ? d - 360 : d
}

/** Closed ring of [lon, lat] around a point, for drawing the accuracy circle. */
export function circleRing(c: LatLon, radiusM: number, steps = 48): [number, number][] {
  const ring: [number, number][] = []
  for (let i = 0; i <= steps; i++) {
    const a = ((i % steps) / steps) * 2 * Math.PI
    ring.push([
      c.lon + (radiusM * Math.sin(a)) / (M_PER_DEG * Math.cos(rad(c.lat))),
      c.lat + (radiusM * Math.cos(a)) / M_PER_DEG,
    ])
  }
  return ring
}

/** Exponential smoothing of a compass direction. Works on the unit vector, so 359° to 1° is a small step. */
export class HeadingFilter {
  private x = 0
  private y = 0
  private t: number | null = null

  push(headingDeg: number, t: number, tauS: number): number {
    const k = this.t === null || tauS <= 0 ? 1 : 1 - Math.exp(-Math.max(0, t - this.t) / 1000 / tauS)
    this.x += k * (Math.sin(rad(headingDeg)) - this.x)
    this.y += k * (Math.cos(rad(headingDeg)) - this.y)
    this.t = t
    return norm360(deg(Math.atan2(this.x, this.y)))
  }
}
