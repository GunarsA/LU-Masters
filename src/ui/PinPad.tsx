import { useRef, useState } from 'react'
import { CORNER_HOLD_MS, PIN } from '../study-config.ts'
import { Icon } from './icons.tsx'

/** Invisible area in the top left corner. Holding it opens the PIN screen. */
export function HoldCorner({ onHeld }: { onHeld: () => void }) {
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const cancel = () => clearTimeout(timer.current)
  return (
    <div
      className="hold-corner"
      data-testid="corner"
      onPointerDown={() => {
        cancel()
        timer.current = setTimeout(onHeld, CORNER_HOLD_MS)
      }}
      onPointerUp={cancel}
      onPointerCancel={cancel}
      onPointerLeave={cancel}
      onContextMenu={(e) => e.preventDefault()}
    />
  )
}

export function PinPad({ onCorrect, onCancel }: { onCorrect: () => void; onCancel: () => void }) {
  const [typed, setTyped] = useState('')
  const [wrong, setWrong] = useState(false)
  const type = (digit: string) => {
    const next = typed + digit
    if (next.length < PIN.length) {
      setWrong(false)
      return setTyped(next)
    }
    if (next === PIN) return onCorrect()
    setTyped('')
    setWrong(true)
  }
  return (
    <div className="pin-page" role="dialog" aria-label="PIN">
      <b>Pētnieka PIN</b>
      <div className={wrong ? 'pin-dots wrong' : 'pin-dots'}>
        {[...PIN].map((_, i) => <i key={i} className={i < typed.length ? 'on' : undefined} />)}
      </div>
      <div className="keys">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => <button key={d} onClick={() => type(d)}>{d}</button>)}
        <button className="plain" onClick={onCancel}>Atcelt</button>
        <button onClick={() => type('0')}>0</button>
        <button className="plain" aria-label="Dzēst" onClick={() => setTyped(typed.slice(0, -1))}><Icon name="erase" /></button>
      </div>
    </div>
  )
}
