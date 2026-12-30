import type { Sample } from '../engine/types.ts'

type GpsSample = Extract<Sample, { type: 'gps' }>

/** The two views word these in their own language. */
export type GpsProblem = 'unsupported' | 'blocked' | 'waiting'

const valid = (n: number | null) => (n === null || Number.isNaN(n) || n < 0 ? null : n)

export function startGps(onSample: (s: GpsSample) => void, onError: (problem: GpsProblem) => void): () => void {
  if (!('geolocation' in navigator)) {
    onError('unsupported')
    return () => {}
  }
  const id = navigator.geolocation.watchPosition(
    ({ coords: c, timestamp }) =>
      onSample({
        type: 'gps',
        t: Date.now(),
        fixT: timestamp,
        lat: c.latitude,
        lon: c.longitude,
        acc: c.accuracy,
        heading: valid(c.heading),
        speed: valid(c.speed),
      }),
    (e) => onError(e.code === e.PERMISSION_DENIED ? 'blocked' : 'waiting'),
    { enableHighAccuracy: true, maximumAge: 0 },
  )
  return () => navigator.geolocation.clearWatch(id)
}
