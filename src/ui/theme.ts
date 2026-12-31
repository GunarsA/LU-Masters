import { useEffect, useLayoutEffect, useState } from 'react'

export type Theme = 'auto' | 'light' | 'dark'
export const THEMES = [
  ['auto', 'Automatic'],
  ['light', 'Light'],
  ['dark', 'Dark'],
] as const satisfies readonly (readonly [Theme, string])[]

const KEY = 'theme'
const phoneIsDark = matchMedia('(prefers-color-scheme: dark)')

function stored(): Theme {
  const t = localStorage.getItem(KEY)
  return THEMES.some(([k]) => k === t) ? (t as Theme) : 'auto'
}

/** Colours of the researcher view. Participants always get the light ones, so that everyone sees the same map. */
export function useTheme(participant: boolean) {
  const [theme, setTheme] = useState(stored)
  const [phoneDark, setPhoneDark] = useState(phoneIsDark.matches)
  useEffect(() => {
    const onChange = () => setPhoneDark(phoneIsDark.matches)
    phoneIsDark.addEventListener('change', onChange)
    return () => phoneIsDark.removeEventListener('change', onChange)
  }, [])

  const dark = !participant && (theme === 'dark' || (theme === 'auto' && phoneDark))
  useLayoutEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light'
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#111114' : '#f2f2f6')
  }, [dark])

  return {
    theme,
    dark,
    onTheme: (t: Theme) => {
      setTheme(t)
      localStorage.setItem(KEY, t)
    },
  }
}
