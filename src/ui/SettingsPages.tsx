import { useEffect, useState } from 'react'
import { DEFAULT_SETTINGS, NUMBER_SETTINGS, type Settings, type Trigger } from '../engine/settings.ts'
import { Page, SelectRow } from './parts.tsx'
import { type Theme, THEMES } from './theme.ts'

export const TRIGGERS = [
  ['distance', 'Near a junction'],
  ['slowdown', 'Walking slowly'],
  ['both', 'Slowly near a junction'],
] as const satisfies readonly (readonly [Trigger, string])[]

export function HybridPage({ settings, onSettings, onBack }: {
  settings: Settings
  onSettings: (s: Settings) => void
  onBack: () => void
}) {
  return (
    <Page title="Hybrid settings" onBack={onBack}>
      <div className="group">
        <SelectRow label="Switch when" value={settings.trigger} options={TRIGGERS}
          onChange={(trigger) => onSettings({ ...settings, trigger })} />
      </div>
      <div className="group">
        {NUMBER_SETTINGS.map(([key, label]) => (
          <label className="r" key={key}>
            {label}
            <NumberInput value={settings[key]} onChange={(v) => onSettings({ ...settings, [key]: v })} />
          </label>
        ))}
      </div>
      <div className="group">
        <button className="r link" onClick={() => onSettings({ ...DEFAULT_SETTINGS, mode: settings.mode })}>
          Reset to defaults
        </button>
      </div>
      <p className="hint">For test walks and replay. Participants always get the defaults.</p>
    </Page>
  )
}

export function ToolsPage({
  junctions, canLoadHere, canChange, theme, onTheme, compact, onCompact, onLoadHere, onStudyArea, onError, onBack,
}: {
  junctions: string
  canLoadHere: boolean
  canChange: boolean
  theme: Theme
  onTheme: (t: Theme) => void
  compact: boolean
  onCompact: (on: boolean) => void
  onLoadHere: () => Promise<void>
  onStudyArea: () => Promise<void>
  onError: (message: string) => void
  onBack: () => void
}) {
  const [busy, setBusy] = useState(false)
  const run = async (job: () => Promise<void>) => {
    setBusy(true)
    try {
      await job()
    } catch (e) {
      onError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Page title="Tools" onBack={onBack}>
      <div className="label">Display</div>
      <div className="group">
        <SelectRow label="Appearance" value={theme} options={THEMES} onChange={onTheme} />
        <button className="r" role="switch" aria-checked={compact} onClick={() => onCompact(!compact)}>
          Compact panel<i className="switch" />
        </button>
      </div>
      <p className="hint">
        Automatic follows the phone. Compact means smaller text under the map. The participant's screen is always
        light and never compact.
      </p>
      <div className="label">Junctions and traffic lights</div>
      <div className="group">
        <div className="r">In use<span className="v">{busy ? 'Loading…' : junctions}</span></div>
        <button className="r link" disabled={busy || !canLoadHere} onClick={() => void run(onLoadHere)}>
          Load junctions around me
        </button>
        <button className="r link" disabled={busy || !canChange} onClick={() => void run(onStudyArea)}>
          Use the study area
        </button>
      </div>
      <p className="hint">
        Loads about 1 km around you and needs your location. This sends your approximate location to a public
        OpenStreetMap server. Not available while recording.
      </p>
      <p className="hint">Test checkpoints are made on the New walk page.</p>
      <p className="hint">Version {__APP_VERSION__}</p>
    </Page>
  )
}

/** Keeps half-typed text such as "" or "1." without passing it on. */
function NumberInput({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  const [text, setText] = useState(String(value))
  useEffect(() => setText((t) => (Number(t) === value && t !== '' ? t : String(value))), [value])
  return (
    <input
      className="number"
      inputMode="decimal"
      value={text}
      onChange={(e) => {
        const t = e.target.value.replace(',', '.')
        setText(t)
        if (t.trim() !== '' && Number.isFinite(Number(t)) && Number(t) >= 0) onChange(Number(t))
      }}
      onBlur={() => setText(String(value))}
    />
  )
}
