import Dexie, { type EntityTable } from 'dexie'
import type { Sample, SessionInfo, WalkLog } from '../engine/types.ts'

interface Chunk {
  seq: number
  sessionId: string
  samples: Sample[]
}

const db = new Dexie('map-study') as Dexie & {
  sessions: EntityTable<SessionInfo, 'id'>
  chunks: EntityTable<Chunk, 'seq'>
}
db.version(1).stores({ sessions: 'id, startedAt', chunks: '++seq, sessionId' })

const FLUSH_MS = 1000

/** Writes samples to the phone about once a second, so a crash loses at most the last second. */
export class Recorder {
  readonly info: SessionInfo
  count = 0
  private buffer: Sample[] = []
  private readonly timer: ReturnType<typeof setInterval>
  private readonly onError: (message: string) => void

  private constructor(info: SessionInfo, onError: (message: string) => void) {
    this.info = info
    this.onError = onError
    this.timer = setInterval(() => void this.flush(), FLUSH_MS)
  }

  static async start(info: SessionInfo, onError: (message: string) => void): Promise<Recorder> {
    await db.sessions.add(info)
    return new Recorder(info, onError)
  }

  add(s: Sample): void {
    this.buffer.push(s)
    this.count++
  }

  async flush(): Promise<void> {
    if (this.buffer.length === 0) return
    const samples = this.buffer
    this.buffer = []
    try {
      await db.chunks.add({ sessionId: this.info.id, samples })
    } catch (e) {
      this.buffer = samples.concat(this.buffer)
      this.onError(`Recording cannot be saved: ${e instanceof Error ? e.message : String(e)}`)
    }
  }

  async stop(): Promise<void> {
    clearInterval(this.timer)
    await this.flush()
    await db.sessions.update(this.info.id, { endedAt: Date.now() })
  }
}

export const listSessions = (): Promise<SessionInfo[]> => db.sessions.orderBy('startedAt').reverse().toArray()

export async function readLog(session: SessionInfo): Promise<WalkLog> {
  const chunks = await db.chunks.where('sessionId').equals(session.id).sortBy('seq')
  return { format: 'map-study-log', version: 1, session, samples: chunks.flatMap((c) => c.samples) }
}

export async function deleteSession(id: string): Promise<void> {
  await db.transaction('rw', db.sessions, db.chunks, async () => {
    await db.chunks.where('sessionId').equals(id).delete()
    await db.sessions.delete(id)
  })
}
