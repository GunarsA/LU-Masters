import { expect, it } from 'vitest'
import { mapStyle } from './mapStyles.ts'

it('dark changes only colours, so it can be switched on a live map', () => {
  for (const kind of ['minimal', 'landmarks', 'detailed'] as const) {
    const [light, dark] = [mapStyle(kind), mapStyle(kind, true)]
    const bare = (s: typeof light) => s.layers.map(({ paint, ...rest }) => ({ ...rest, paint: Object.keys(paint ?? {}) }))
    expect(bare(dark)).toEqual(bare(light))
    expect(dark).not.toEqual(light)
  }
})
