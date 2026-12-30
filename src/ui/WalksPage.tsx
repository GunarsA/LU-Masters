import { useState } from 'react'
import { parseWalkLog, type SessionInfo, type WalkLog } from '../engine/types.ts'
import { exportLog } from '../log/export.ts'
import { deleteSession, readLog } from '../log/store.ts'
import { Icon } from './icons.tsx'
import { Confirm, Page, type Question } from './parts.tsx'

interface Props {
  sessions: SessionInfo[]
  recordingId: string | null
  onChanged: () => Promise<void>
  onReplay: (log: WalkLog) => void
  onError: (message: string) => void
  onBack: () => void
}

export function WalksPage(p: Props) {
  const [busy, setBusy] = useState(false)
  const [question, setQuestion] = useState<Question | null>(null)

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
  const remove = (s: SessionInfo) =>
    setQuestion({
      title: 'Delete this walk?',
      text: `${title(s)}, ${when(s)}. It cannot be restored. Export it first if you need it.`,
      yes: 'Delete', no: 'Cancel', danger: true,
      onYes: () => void run(async () => {
        await deleteSession(s.id)
        await p.onChanged()
      }),
    })

  return (
    <Page title="Saved walks" onBack={p.onBack}>
      {p.sessions.length === 0 && <p className="hint">None yet.</p>}
      {p.sessions.map((s) => {
        const recording = s.id === p.recordingId
        return (
          <div className="group walk" key={s.id}>
            <div className="r tall">
              <span><b>{title(s)}</b><span className="cap">{when(s)}, {length(s, recording)}</span></span>
              {!recording && (
                <span className="tools">
                  <button aria-label="Replay" disabled={busy || p.recordingId !== null}
                    onClick={() => void run(async () => p.onReplay(await readLog(s)))}><Icon name="play" /></button>
                  <button aria-label="Export" disabled={busy}
                    onClick={() => void run(async () => exportLog(await readLog(s)))}><Icon name="share" /></button>
                  <button aria-label="Delete" className="danger" disabled={busy} onClick={() => remove(s)}><Icon name="trash" /></button>
                </span>
              )}
            </div>
          </div>
        )
      })}
      <div className="group">
        <label className="r link">
          Replay an exported file
          <input
            type="file"
            accept=".json,application/json"
            disabled={p.recordingId !== null}
            onChange={(e) => {
              const file = e.target.files?.[0]
              e.target.value = ''
              if (file) void run(async () => p.onReplay(parseWalkLog(await file.text())))
            }}
          />
        </label>
      </div>
      <Confirm question={question} onClose={() => setQuestion(null)} />
    </Page>
  )
}

const title = (s: SessionInfo) => (s.study ? `Participant ${s.study.participant}, ${s.study.group}` : 'Test walk')
const when = (s: SessionInfo) =>
  new Date(s.startedAt).toLocaleString('lv-LV', { dateStyle: 'short', timeStyle: 'short' })

function length(s: SessionInfo, recording: boolean): string {
  if (recording) return 'recording now'
  if (s.endedAt === null) return 'ended unexpectedly'
  const min = `${Math.max(1, Math.round((s.endedAt - s.startedAt) / 60_000))} min`
  return s.endedEarly ? `${min}, ended early` : min
}
