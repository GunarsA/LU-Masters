import { useEffect, useState } from 'react'
import type { Sample } from '../engine/types.ts'
import type { Live } from '../log/live.ts'
import { startCompass } from '../sensors/compass.ts'
import { startGps, type GpsProblem } from '../sensors/gps.ts'
import { keepAwake } from '../sensors/wakeLock.ts'

/** Feeds the phone's sensors into `live` while `running`. `onSample` must keep its identity. */
export function useSensors(live: Live, running: boolean, onSample?: (s: Sample) => void) {
  const [awake, setAwake] = useState(false)
  const [gpsProblem, setGpsProblem] = useState<GpsProblem | null>(null)

  useEffect(() => {
    if (!running) return
    const push = (s: Sample) => {
      live.push(s)
      onSample?.(s)
    }
    const stops = [
      startGps((s) => {
        setGpsProblem(null)
        push(s)
      }, setGpsProblem),
      startCompass(push),
      keepAwake((on) => {
        live.setAwake(on)
        setAwake(on)
      }),
    ]
    return () => {
      stops.forEach((stop) => stop())
      setAwake(false)
      setGpsProblem(null)
    }
  }, [live, running, onSample])

  useEffect(() => {
    const onVisibility = () => {
      live.event({ type: 'visibility', t: Date.now(), visible: document.visibilityState === 'visible' })
      if (document.visibilityState === 'hidden') void live.recorder?.flush()
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => document.removeEventListener('visibilitychange', onVisibility)
  }, [live])

  return { awake, gpsProblem }
}
