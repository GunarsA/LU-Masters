import type { ExpressionSpecification, FilterSpecification, LayerSpecification, StyleSpecification } from 'maplibre-gl'
import type { MapStyle } from '../engine/types.ts'

// Three map styles on the same data and colours. Only the place labels differ.
const LIGHT = {
  land: '#f5f4f0', park: '#d2eac3', pitch: '#c4e2b4', water: '#a8d5f0', building: '#e7e4dd', buildingLine: '#d9d5cc',
  street: '#ffffff', streetLine: '#dcd8cf', major: '#fdeab0', majorLine: '#ecd08a', path: '#ffffff', rail: '#cfcbc4',
  text: '#5b5f66', parkText: '#3f7d3a', waterText: '#3f7ea6', placeText: '#6b5b4b',
  halo: '#fff', waterHalo: '#ffffffb0', parkHalo: '#ffffffc0',
}
/** For the researcher view only. */
const DARK: typeof LIGHT = {
  land: '#1b1c20', park: '#20352a', pitch: '#284233', water: '#1c3a50', building: '#26272c', buildingLine: '#33353b',
  street: '#44464e', streetLine: '#2a2b31', major: '#6e5d33', majorLine: '#40371f', path: '#565963', rail: '#4d4f57',
  text: '#c6c9d1', parkText: '#8fce97', waterText: '#86bfe3', placeText: '#d6c4ae',
  halo: '#1b1c20', waterHalo: '#1b1c20b0', parkHalo: '#1b1c20c0',
}
const LANDMARKS = ['place_of_worship', 'school', 'college', 'museum', 'monument', 'castle', 'attraction',
  'theatre', 'town_hall', 'library', 'hospital', 'stadium', 'railway']

type Expr = ExpressionSpecification
const line = (filter: Expr): FilterSpecification => ['all', ['==', ['geometry-type'], 'LineString'], filter]
const cls = (...names: string[]): Expr => ['match', ['get', 'class'], names, true, false]
const width = (a: number, b: number, c: number): Expr => ['interpolate', ['exponential', 1.5], ['zoom'], 13, a, 16, b, 19, c]
const NAME: Expr = ['coalesce', ['get', 'name'], ['get', 'name:latin']]

const src = { source: 'osm' }

/** The only layer that differs between the styles. */
export function placesLayer(kind: MapStyle, dark = false): LayerSpecification | null {
  const C = dark ? DARK : LIGHT
  if (kind === 'minimal') return null
  return {
    id: 'places', type: 'symbol', ...src, 'source-layer': 'poi', minzoom: 14,
    filter: ['all', ['has', 'name'], kind === 'landmarks' ? cls(...LANDMARKS) : ['!', cls('park')]],
    layout: {
      'icon-image': ['get', 'class'], 'icon-size': 0.85, 'text-field': NAME, 'text-font': ['Noto Sans Regular'],
      'text-size': 11, 'text-anchor': 'top', 'text-offset': [0, 0.9], 'text-max-width': 8, 'text-optional': true,
      'symbol-sort-key': ['get', 'rank'], 'text-padding': 6, 'icon-padding': 6,
    },
    paint: { 'text-color': C.placeText, 'text-halo-color': C.halo, 'text-halo-width': 1.4 },
  }
}

export function mapStyle(kind: MapStyle, dark = false): StyleSpecification {
  const C = dark ? DARK : LIGHT
  const places = placesLayer(kind, dark)
  const road = (id: string, filter: Expr, color: string, w: Expr): LayerSpecification => ({
    id, type: 'line', ...src, 'source-layer': 'transportation', filter: line(filter),
    layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': color, 'line-width': w },
  })
  const minor = cls('minor', 'pedestrian', 'busway')
  const major = cls('trunk', 'primary', 'secondary', 'tertiary', 'motorway')
  const roadLabel = (id: string, filter: Expr, minzoom: number, size: Expr): LayerSpecification => ({
    id, type: 'symbol', ...src, 'source-layer': 'transportation_name', minzoom, filter,
    layout: {
      'symbol-placement': 'line', 'symbol-spacing': 280, 'text-field': NAME, 'text-font': ['Noto Sans Regular'],
      'text-size': size, 'text-rotation-alignment': 'map', 'text-letter-spacing': 0.01,
    },
    paint: { 'text-color': C.text, 'text-halo-color': C.halo, 'text-halo-width': 1.6 },
  })
  return {
    version: 8,
    glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
    sprite: 'https://tiles.openfreemap.org/sprites/ofm_f384/ofm',
    sources: { osm: { type: 'vector', url: 'https://tiles.openfreemap.org/planet' } },
    layers: [
      { id: 'land', type: 'background', paint: { 'background-color': C.land } },
      { id: 'grass', type: 'fill', ...src, 'source-layer': 'landcover', filter: cls('grass', 'wood'), paint: { 'fill-color': C.park, 'fill-opacity': 0.7 } },
      { id: 'park', type: 'fill', ...src, 'source-layer': 'park', paint: { 'fill-color': C.park } },
      { id: 'pitch', type: 'fill', ...src, 'source-layer': 'landuse', filter: cls('pitch', 'track'), paint: { 'fill-color': C.pitch } },
      { id: 'water', type: 'fill', ...src, 'source-layer': 'water', paint: { 'fill-color': C.water } },
      { id: 'building', type: 'fill', ...src, 'source-layer': 'building', paint: { 'fill-color': C.building, 'fill-outline-color': C.buildingLine } },
      road('path', cls('path', 'track'), C.path, width(0.8, 2.2, 7)),
      road('service', cls('service'), C.street, width(0.5, 4, 14)),
      road('rail', cls('rail', 'transit'), C.rail, width(0.6, 1.2, 3)),
      road('minor-line', minor, C.streetLine, width(2.2, 13, 46)),
      road('major-line', major, C.majorLine, width(3.4, 16, 56)),
      road('minor', minor, C.street, width(1.4, 11.4, 43)),
      road('major', major, C.major, width(2.4, 14.4, 53)),
      roadLabel('minor-name', cls('minor', 'pedestrian'), 14.5, ['interpolate', ['linear'], ['zoom'], 14.5, 10.5, 17, 13]),
      roadLabel('major-name', major, 13.5, ['interpolate', ['linear'], ['zoom'], 14, 11.5, 17, 14]),
      {
        id: 'water-name', type: 'symbol', ...src, 'source-layer': 'water_name', filter: ['has', 'name'],
        layout: { 'text-field': NAME, 'text-font': ['Noto Sans Italic'], 'text-size': 12 },
        paint: { 'text-color': C.waterText, 'text-halo-color': C.waterHalo, 'text-halo-width': 1.2 },
      },
      {
        id: 'park-name', type: 'symbol', ...src, 'source-layer': 'poi', filter: ['all', ['has', 'name'], cls('park')],
        layout: { 'text-field': NAME, 'text-font': ['Noto Sans Bold'], 'text-size': 12.5, 'text-max-width': 7 },
        paint: { 'text-color': C.parkText, 'text-halo-color': C.parkHalo, 'text-halo-width': 1.4 },
      },
      ...(places ? [places] : []),
    ],
  }
}
