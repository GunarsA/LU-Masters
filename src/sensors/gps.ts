import type { Sample } from '../engine/types.ts'

type GpsSample = Extract<Sample, { type: 'gps' }>

const valid = (n: number | null) => (n === null || Number.isNaN(n) || n < 0 ? null : n)

export function startGps(onSample: (s: GpsSample) => void, onError: (message: string) => void): () => void {
  if (!('geolocation' in navigator)) {
    onError('This device has no location service.')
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
    (e) =>
      onError(
        e.code === e.PERMISSION_DENIED
          ? 'Location is blocked. Allow it for this site in the browser settings.'
          : 'No location yet. Go outdoors and wait a moment.',
      ),
    { enableHighAccuracy: true, maximumAge: 0 },
  )
  return () => navigator.geolocation.clearWatch(id)
}
