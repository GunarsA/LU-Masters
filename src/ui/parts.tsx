import { type ReactNode, useEffect, useRef, useState } from 'react'
import { locationHelp } from '../sensors/locationHelp.ts'
import { Icon } from './icons.tsx'

export function clock(ms: number): string {
  const s = Math.floor(ms / 1000)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

/** The current time, updated while the component is shown. */
export function useNow(intervalMs = 500): number {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs)
    return () => clearInterval(id)
  }, [intervalMs])
  return now
}

/** Height of an element including the space between it and the bottom of the screen. */
export function useCovered() {
  const ref = useRef<HTMLDivElement>(null)
  const [height, setHeight] = useState(0)
  useEffect(() => {
    if (!ref.current) return
    const el = ref.current
    const measure = () => setHeight(Math.round(window.innerHeight - el.getBoundingClientRect().top))
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    window.addEventListener('resize', measure)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', measure)
    }
  }, [])
  return [ref, height] as const
}

export function Page({ title, onBack, foot, children }: {
  title: string
  onBack: () => void
  foot?: ReactNode
  children: ReactNode
}) {
  return (
    <div className="page">
      <div className="page-body">
        <button className="round back" aria-label="Back" onClick={onBack}><Icon name="back" /></button>
        <h1>{title}</h1>
        {children}
      </div>
      {foot && <div className="foot">{foot}</div>}
    </div>
  )
}

export function LocationHelp() {
  const { title, steps } = locationHelp({
    userAgent: navigator.userAgent,
    maxTouchPoints: navigator.maxTouchPoints,
    standalone: (navigator as { standalone?: boolean }).standalone === true,
  })
  return (
    <div className="message help" role="alert">
      <b>{title}</b>
      <ol>{steps.map((s) => <li key={s}>{s}</li>)}</ol>
    </div>
  )
}

/** A row that opens the phone's own picker. */
export function SelectRow<T extends string>({ label, value, options, onChange, disabled }: {
  label: string
  value: T
  options: readonly (readonly [T, string])[]
  onChange: (v: T) => void
  disabled?: boolean
}) {
  return (
    <label className="r">
      {label}
      <span className="v">{options.find(([v]) => v === value)?.[1]} <Icon name="chevron" /></span>
      <select value={value} disabled={disabled} onChange={(e) => onChange(e.target.value as T)}>
        {options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
      </select>
    </label>
  )
}

export interface Question {
  title: string
  text: string
  yes: string
  no: string
  danger?: boolean
  /** Makes "no" the main button, for things that should not happen by accident. */
  preferNo?: boolean
  onYes: () => void
  /** A third, less common choice, shown last. */
  other?: { text: string; onClick: () => void }
}

/** Used instead of the browser's own dialog, which stops the app, and with it the recording, while open. */
export function Confirm({ question: q, onClose }: { question: Question | null; onClose: () => void }) {
  if (!q) return null
  const yes = (
    <button
      key="yes"
      className={`${q.preferNo ? 'secondary' : 'primary'}${q.danger ? ' danger' : ''}`}
      onClick={() => {
        onClose()
        q.onYes()
      }}
    >
      {q.yes}
    </button>
  )
  const no = <button key="no" className={q.preferNo ? 'primary' : 'secondary'} onClick={onClose}>{q.no}</button>
  return (
    <div className="shade">
      <div className="dialog" role="alertdialog" aria-label={q.title}>
        <b>{q.title}</b>
        <p>{q.text}</p>
        {q.preferNo ? [no, yes] : [yes, no]}
        {q.other && (
          <button
            className="quiet danger"
            onClick={() => {
              onClose()
              q.other!.onClick()
            }}
          >
            {q.other.text}
          </button>
        )}
      </div>
    </div>
  )
}
