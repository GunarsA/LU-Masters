import type { WalkLog } from '../engine/types.ts'

export function logFileName(log: WalkLog): string {
  const d = new Date(log.session.startedAt)
  const p = (n: number) => String(n).padStart(2, '0')
  const day = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
  const study = log.session.study
  const who = study ? `P${study.participant}-${study.group}-` : ''
  // .gitignore relies on the "walk-" at the start.
  return `walk-${who}${day}-${p(d.getHours())}${p(d.getMinutes())}-${log.session.id.slice(0, 4)}.json`
}

/** Share sheet where the phone supports it (installed iPhone apps cannot download reliably), else a download. */
export async function exportLog(log: WalkLog): Promise<void> {
  const file = new File([JSON.stringify(log)], logFileName(log), { type: 'application/json' })
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] })
      return
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return // closed by the user
    }
  }
  const url = URL.createObjectURL(file)
  const a = document.createElement('a')
  a.href = url
  a.download = file.name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}
