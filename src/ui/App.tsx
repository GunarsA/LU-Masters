import { useEffect, useState } from 'react'
import type { WalkLog } from '../engine/types.ts'
import { getSession, readLog, type Recorder } from '../log/store.ts'
import { ParticipantView } from './ParticipantView.tsx'
import { ResearcherView } from './ResearcherView.tsx'
import { useTheme } from './theme.ts'

/** Holds the id of the walk while the phone is with a participant, so a reload returns to it. */
const LOCK = 'participantWalk'

type View =
  | { name: 'loading' }
  | { name: 'researcher'; showWalks: boolean; error?: string }
  | { name: 'participant'; log: WalkLog; recorder: Recorder | null }

async function firstView(): Promise<View> {
  const id = localStorage.getItem(LOCK)
  if (!id) return { name: 'researcher', showWalks: false }
  try {
    const session = await getSession(id)
    if (session?.study) return { name: 'participant', log: await readLog(session), recorder: null }
    localStorage.removeItem(LOCK)
    return { name: 'researcher', showWalks: false }
  } catch (e) {
    return { name: 'researcher', showWalks: false, error: `The participant's walk could not be opened: ${String(e)}` }
  }
}

export function App() {
  const [view, setView] = useState<View>({ name: 'loading' })
  const look = useTheme(view.name === 'loading' ? localStorage.getItem(LOCK) !== null : view.name === 'participant')
  useEffect(() => void firstView().then(setView), [])
  useEffect(() => {
    document.documentElement.lang = view.name === 'participant' ? 'lv' : 'en'
  }, [view.name])

  if (view.name === 'loading') return null
  if (view.name === 'participant') {
    return (
      <ParticipantView
        log={view.log}
        recorder={view.recorder}
        onExit={() => {
          localStorage.removeItem(LOCK)
          setView({ name: 'researcher', showWalks: true })
        }}
      />
    )
  }
  return (
    <ResearcherView
      showWalks={view.showWalks}
      error={view.error}
      look={look}
      onHandOver={(recorder) => {
        localStorage.setItem(LOCK, recorder.info.id)
        const log: WalkLog = { format: 'map-study-log', version: 1, session: recorder.info, samples: [] }
        setView({ name: 'participant', log, recorder })
      }}
    />
  )
}
