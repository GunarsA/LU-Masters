import { useEffect, useState } from 'react'
import { DEFAULT_SETTINGS, NUMBER_SETTINGS, type Settings, type Trigger } from '../engine/settings.ts'
import { parseWalkLog, type SessionInfo, type WalkLog } from '../engine/types.ts'
import { exportLog } from '../log/export.ts'
import { deleteSession, listSessions, readLog } from '../log/store.ts'

interface Props {
  settings: Settings
  onSettings: (s: Settings) => void
  pointsLabel: string
  canLoadHere: boolean
  recordingId: string | null
  onLoadHere: () => Promise<void>
  onStudyArea: () => Promise<void>
  onReplay: (log: WalkLog) => void
  onError: (message: string) => void
  onClose: () => void
}

export function Menu(p: Props) {
  const [sessions, setSessions] = useState<SessionInfo[]>([])
  const [busy, setBusy] = useState(false)
  const refresh = () => listSessions().then(setSessions, (e: unknown) => p.onError(String(e)))
  useEffect(() => void refresh(), [])

  const run = async (job: () => Promise<void>) => {
    setBusy(true)
    try {
      await job()
    } catch (e) {
      p.onError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="menu" role="dialog" aria-label="Menu">
      <header>
        <h1>Menu</h1>
        <button onClick={p.onClose}>Close</button>
      </header>

      <section>
        <h2>Junctions</h2>
        <p>{p.pointsLabel}</p>
        <div className="row">
          <button disabled={busy || !p.canLoadHere} onClick={() => void run(p.onLoadHere)}>
            {busy ? 'Loading…' : 'Load junctions here'}
          </button>
          <button disabled={busy || p.recordingId !== null} onClick={() => void run(p.onStudyArea)}>
            Use study area
          </button>
        </div>
        <p className="hint">
          Loads about 1 km around you. This sends your approximate location to a public OpenStreetMap server.
          Not available while recording.
        </p>
      </section>

      <section>
        <h2>Walks on this device</h2>
        {sessions.length === 0 && <p>None yet.</p>}
        {sessions.map((s) => (
          <div className="walk" key={s.id}>
            <span>{describe(s, p.recordingId)}</span>
            {s.id !== p.recordingId && (
              <div className="row">
                <button disabled={busy} onClick={() => void run(async () => exportLog(await readLog(s)))}>Export</button>
                <button
                  disabled={busy || p.recordingId !== null}
                  onClick={() => void run(async () => p.onReplay(await readLog(s)))}
                >
                  Replay
                </button>
                <button
                  className="danger"
                  disabled={busy}
                  onClick={() => {
                    if (confirm('Delete this walk from the device? Export it first if you need it.')) {
                      void run(async () => {
                        await deleteSession(s.id)
                        await refresh()
                      })
                    }
                  }}
                >
                  Delete
                </button>
              </div>
            )}
          </div>
        ))}
        <label className={`file ${p.recordingId ? 'disabled' : ''}`}>
          Replay an exported file
          <input
            type="file"
            accept=".json,application/json"
            disabled={p.recordingId !== null}
            onChange={(e) => {
              const file = e.target.files?.[0]
              if (file) void run(async () => p.onReplay(parseWalkLog(await file.text())))
            }}
          />
        </label>
      </section>

      <section>
        <h2>Hybrid settings</h2>
        <label className="field">
          <span>Switch when</span>
          <select
            value={p.settings.trigger}
            onChange={(e) => p.onSettings({ ...p.settings, trigger: e.target.value as Trigger })}
          >
            <option value="distance">near a junction</option>
            <option value="slowdown">walking slowly</option>
            <option value="both">walking slowly near a junction</option>
          </select>
        </label>
        {NUMBER_SETTINGS.map(([key, label]) => (
          <label className="field" key={key}>
            <span>{label}</span>
            <NumberInput value={p.settings[key]} onChange={(v) => p.onSettings({ ...p.settings, [key]: v })} />
          </label>
        ))}
        <button onClick={() => p.onSettings({ ...DEFAULT_SETTINGS, mode: p.settings.mode })}>Reset to defaults</button>
      </section>

      <p className="hint">Version {__APP_VERSION__}</p>
    </div>
  )
}

/** Keeps half-typed text such as "" or "1." without passing it on. */
function NumberInput({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  const [text, setText] = useState(String(value))
  useEffect(() => setText((t) => (Number(t) === value && t !== '' ? t : String(value))), [value])
  return (
    <input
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

function describe(s: SessionInfo, recordingId: string | null): string {
  const start = new Date(s.startedAt).toLocaleString('lv-LV', { dateStyle: 'short', timeStyle: 'short' })
  if (s.id === recordingId) return `${start}, recording now`
  if (s.endedAt === null) return `${start}, ended unexpectedly`
  return `${start}, ${Math.max(1, Math.round((s.endedAt - s.startedAt) / 60000))} min`
}
