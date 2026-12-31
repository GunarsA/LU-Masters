import { Engine, type EngineState } from '../engine/engine.ts'
import type { Settings } from '../engine/settings.ts'
import type { DecisionPoint, Sample } from '../engine/types.ts'
import type { Recorder } from './store.ts'

/** The engine fed by the phone, plus the recorder that saves what goes in and which switches come out. */
export class Live {
  engine: Engine
  recorder: Recorder | null = null
  /** Whether the phone is kept from locking its screen. Null until known. */
  private awake: boolean | null = null
  onState: (state: EngineState) => void = () => {}
  /** Read on every frame by the map. */
  readonly stateRef: { current: EngineState }

  constructor(settings: Settings, points: DecisionPoint[]) {
    this.engine = new Engine(settings, points)
    this.stateRef = { current: this.engine.state }
  }

  log(s: Sample): void {
    this.recorder?.add(s)
  }

  setAwake(awake: boolean): void {
    this.awake = awake
    this.logAwake()
  }

  /** Also called when a recording starts, since the lock may have been taken before. */
  logAwake(): void {
    if (this.awake === null) return
    this.log({ type: 'note', t: Date.now(), text: this.awake ? 'screen lock held off' : 'screen lock not held off' })
  }

  /** Something that happened to the app itself. The engine needs it too, so that a replay gives the same result. */
  event(s: Extract<Sample, { type: 'visibility' | 'resume' }>): void {
    this.log(s)
    this.engine.push(s)
  }

  push(s: Sample): void {
    this.log(s)
    this.change(s.t, () => this.engine.push(s))
  }

  /** Logs a switch whether a sensor sample or a changed setting caused it. */
  change(t: number, change: () => void): void {
    const before = this.engine.state.orientation
    change()
    const s = this.engine.state
    if (s.orientation !== before) this.log({ type: 'switch', t, orientation: s.orientation, nearestM: s.nearestM })
    this.show(s)
  }

  /** Brings the engine back to where a saved walk left it, without logging anything twice. */
  restore(samples: Sample[]): void {
    for (const s of samples) this.engine.push(s)
    this.show(this.engine.state)
  }

  show(s: EngineState): void {
    this.stateRef.current = s
    this.onState(s)
  }
}
