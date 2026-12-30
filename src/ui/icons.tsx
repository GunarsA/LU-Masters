const svg = (inner: string, box = '0 0 24 24') => `<svg viewBox="${box}" aria-hidden="true">${inner}</svg>`

const PATHS = {
  chevron: '<path d="M9 5l7 7-7 7"/>',
  back: '<path d="M15 5l-7 7 7 7"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  check: '<path d="M4.5 12.5l5 5 10-11"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  centre: '<path d="M20.5 3.5L3.5 10.6l7.3 2.6 2.6 7.3z"/>',
  layers: '<path d="M12 3.5l9 4.8-9 4.8-9-4.8zM3.6 12.6L12 17l8.4-4.4M3.6 16.6L12 21l8.4-4.4"/>',
  tools: '<path d="M4 7h16M4 12h16M4 17h10"/>',
  noMap: '<path d="M9 4L3.5 6.2V20L9 17.8l6 2.2 5.5-2.2V4L15 6.2zM4 3l17 18"/>',
  north: '<path d="M12 3l5.5 17L12 16.5 6.5 20z"/>',
  turn: '<path d="M19.5 12a7.5 7.5 0 1 1-2.4-5.5M17.5 2.5v4.3h-4.3"/>',
  flag: '<path d="M6 21V4M6 4.5h11l-2.5 4 2.5 4H6"/>',
  play: '<path d="M8 5l11 7-11 7z"/>',
  pause: '<path d="M8.5 5v14M15.5 5v14"/>',
  share: '<path d="M12 15V3.5M8 7l4-3.5L16 7M6 11H5v9.5h14V11h-1"/>',
  trash: '<path d="M4.5 6.5h15M9.5 6V3.5h5V6M6.5 6.5l1 14h9l1-14"/>',
  erase: '<path d="M8.5 5.5H21v13H8.5L3 12zM12 9.5l5 5M17 9.5l-5 5"/>',
} as const

export type IconName = keyof typeof PATHS

export function Icon({ name }: { name: IconName }) {
  return <span className="icon" dangerouslySetInnerHTML={{ __html: svg(PATHS[name]) }} />
}

// Map markers are plain elements outside React, so these are strings.
export const flagIcon = svg(PATHS.flag)
export const pinIcon = (visited: boolean) =>
  svg(
    '<path class="shape" d="M17 1C8.2 1 1 8 1 16.7 1 28 17 41 17 41s16-13 16-24.3C33 8 25.8 1 17 1z"/>' +
      (visited
        ? '<path class="tick" d="M10.5 17l4.7 4.7 8.6-9.4"/>'
        : '<circle cx="17" cy="16.5" r="5.5"/>'),
    '0 0 34 42',
  )
