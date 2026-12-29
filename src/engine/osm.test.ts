import { describe, expect, it } from 'vitest'
import type { LatLon } from './geo.ts'
import { findDecisionPoints, type OsmData, pointsFromGeoJson, pointsToGeoJson } from './osm.ts'

// Positions in metres on a local grid.
const at = (x: number, y: number): LatLon => ({ lat: 56.96 + y / 111_320, lon: 24.11 + x / 60_690 })
const NODES: Record<number, LatLon> = {
  1: at(0, 0), 2: at(-100, 0), 3: at(100, 0), 4: at(0, 100), 5: at(0, -100),
  10: at(300, 300), 11: at(250, 300), 12: at(350, 300), 13: at(300, 350),
  20: at(50, 0), 21: at(50, 30), 30: at(300, 200), 31: at(280, 200), 32: at(320, 200),
}
const way = (id: number, nodes: number[], tags: Record<string, string>) =>
  ({ type: 'way' as const, id, nodes, geometry: nodes.map((n) => NODES[n]!), tags })
const corners = [at(200, 195), at(400, 195), at(400, 400), at(200, 400), at(200, 195)]
const park = { type: 'way' as const, id: 99, nodes: [90, 91, 92, 93, 90], geometry: corners, tags: { leisure: 'park' } }
const run = (...elements: OsmData['elements']) => findDecisionPoints({ elements })

describe('findDecisionPoints', () => {
  const streets = [
    way(1, [2, 1, 20, 3], { highway: 'residential' }),
    way(2, [4, 1, 5], { highway: 'residential' }),
  ]
  it('finds where streets cross', () => {
    const points = run(...streets)
    expect(points).toHaveLength(1)
    expect(points[0]!.kind).toBe('street')
  })
  it('ignores pavements, driveways and courtyard paths', () => {
    for (const tags of [
      { highway: 'footway', footway: 'sidewalk' },
      { highway: 'footway', footway: 'crossing' },
      { highway: 'service' },
      { highway: 'footway' },
    ] as Record<string, string>[]) expect(run(...streets, way(3, [20, 21], tags))).toHaveLength(1)
  })
  it('ignores a street split into two ways', () => {
    expect(run(way(1, [2, 1], { highway: 'tertiary' }), way(2, [1, 3], { highway: 'tertiary' }))).toHaveLength(0)
  })
  it('finds forks between paths only inside a park', () => {
    const paths = [way(4, [11, 10, 12], { highway: 'footway' }), way(5, [10, 13], { highway: 'path' })]
    expect(run(...paths)).toHaveLength(0)
    expect(run(park, ...paths)).toEqual([expect.objectContaining({ kind: 'path' })])
  })
  it('understands parks mapped as relations', () => {
    const relation = {
      type: 'relation' as const, id: 98, tags: { leisure: 'park' },
      members: [
        { type: 'way', role: 'outer', geometry: corners.slice(0, 3) },
        { type: 'way', role: 'outer', geometry: corners.slice(2) },
      ],
    }
    const paths = [way(4, [11, 10, 12], { highway: 'footway' }), way(5, [10, 13], { highway: 'path' })]
    expect(run(relation, ...paths)).toHaveLength(1)
  })
  it('counts a park entrance where a path meets the pavement', () => {
    const pavement = way(6, [31, 30, 32], { highway: 'footway', footway: 'sidewalk' })
    expect(run(park, way(7, [30, 10], { highway: 'footway' }), pavement)).toHaveLength(1)
  })
  it('merges the nodes of one junction', () => {
    const wide = [
      way(1, [2, 1, 3], { highway: 'primary' }),
      { ...way(2, [41, 40, 42], { highway: 'primary' }), geometry: [at(-100, 12), at(0, 12), at(100, 12)] },
      { ...way(3, [4, 40, 1, 5], { highway: 'residential' }), geometry: [at(0, 100), at(0, 12), at(0, 0), at(0, -100)] },
    ]
    expect(run(...wide)).toHaveLength(1)
  })
  it('survives GeoJSON', () => {
    const points = run(...streets)
    expect(pointsFromGeoJson(pointsToGeoJson(points))).toEqual(points)
  })
})
