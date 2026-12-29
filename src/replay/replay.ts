import { Engine, type EngineState } from '../engine/engine.ts'
import type { Settings } from '../engine/settings.ts'
import type { WalkLog } from '../engine/types.ts'

const TICK_MS = 50

/** Plays a recorded walk through a fresh engine, using the current settings and the recorded junctions. */
export class Replay {
  readonly log: WalkLog
  readonly durationMs: number
  positionMs = 0
  speed = 5
  playing = false
  private readonly startT: number
  private settings: Settings
  private engine: Engine
  private next = 0
  private timer: ReturnType<typeof setInterval> | undefined
  private readonly onChange: (state: EngineState) => void

  constructor(log: WalkLog, settings: Settings, onChange: (state: EngineState) => void) {
    this.log = log
    this.settings = settings
    this.onChange = onChange
    this.startT = log.samples[0]?.t ?? 0
    this.durationMs = (log.samples.at(-1)?.t ?? 0) - this.startT
    this.engine = new Engine(settings, log.session.points)
  }

  play(): void {
    if (this.playing) return
    if (this.positionMs >= this.durationMs) this.seek(0)
    this.playing = true
    let last = performance.now()
    this.timer = setInterval(() => {
      const now = performance.now()
      this.advance(this.positionMs + (now - last) * this.speed)
      last = now
      if (this.positionMs >= this.durationMs) this.pause()
      this.onChange(this.engine.state)
    }, TICK_MS)
    this.onChange(this.engine.state)
  }

  pause(): void {
    clearInterval(this.timer)
    this.playing = false
    this.onChange(this.engine.state)
  }

  /** Switching depends on history, so any jump recalculates from the start of the walk. */
  seek(ms: number): void {
    this.engine = new Engine(this.settings, this.log.session.points)
    this.next = 0
    this.advance(ms)
    this.onChange(this.engine.state)
  }

  setSettings(settings: Settings): void {
    this.settings = settings
    this.seek(this.positionMs)
  }

  private advance(ms: number): void {
    this.positionMs = Math.min(ms, this.durationMs)
    const { samples } = this.log
    while (this.next < samples.length && samples[this.next]!.t - this.startT <= this.positionMs) {
      this.engine.push(samples[this.next++]!)
    }
  }
}
