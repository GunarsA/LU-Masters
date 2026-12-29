/** Keeps the screen on. The system drops the lock whenever the app is hidden, so it is taken again. */
export function keepAwake(onChange: (active: boolean) => void): () => void {
  let lock: WakeLockSentinel | null = null
  let stopped = false
  const take = async () => {
    if (stopped || document.visibilityState !== 'visible') return
    try {
      const got = await navigator.wakeLock.request('screen')
      if (stopped) return void got.release()
      lock = got
      lock.addEventListener('release', () => onChange(false))
      onChange(true)
    } catch {
      onChange(false) // unsupported, or refused in low-power mode
    }
  }
  void take()
  document.addEventListener('visibilitychange', take)
  return () => {
    stopped = true
    document.removeEventListener('visibilitychange', take)
    void lock?.release()
  }
}
