export interface LocationHelp {
  title: string
  steps: string[]
}

interface Device {
  userAgent: string
  maxTouchPoints: number
  /** Opened from the home screen. Only iPhone and iPad report this. */
  standalone?: boolean
}

/**
 * What to do when location was refused. The browser gives the same answer whether a phone setting, a
 * site setting or the person refused, so the steps cover all three instead of guessing.
 */
export function locationHelp({ userAgent: ua, maxTouchPoints, standalone }: Device): LocationHelp {
  const title = 'No access to location'
  // An iPad says it is a Mac.
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && maxTouchPoints > 1)) {
    // Home screen apps have no "Safari" in their name either, but use Safari's settings.
    const otherApp = /CriOS|FxiOS|EdgiOS|OPiOS|OPT\/|GSA\/|DuckDuckGo|FBAN|FBAV|Instagram|Line\//.test(ua) || !/Safari\//.test(ua)
    if (otherApp && !standalone) {
      return {
        title,
        steps: ['Copy the address of this page.', 'Open it in Safari, not in Chrome or inside another app.', 'If asked about location, tap Allow.'],
      }
    }
    return {
      title,
      steps: [
        'Open Settings → Privacy & Security → Location Services and make sure it is on.',
        'Tap Safari Websites and choose “While Using the App”.',
        'Close this page and open it again. If asked about location, tap Allow.',
      ],
    }
  }
  if (/Android/.test(ua)) {
    return {
      title,
      steps: [
        'Turn on Location in the phone’s settings.',
        'In Settings → Apps, open your browser, then Permissions → Location, and allow it.',
        'In the browser, tap the icon next to the address and allow location for this site.',
        'Close this page and open it again.',
      ],
    }
  }
  return { title, steps: ['Allow location for this site in the browser settings.', 'Reload the page.'] }
}
