import { type RefObject, useEffect, useRef } from 'react'
import { type GeoJSONSource, Map as MapLibreMap, Marker, setWorkerUrl } from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import 'maplibre-gl/dist/maplibre-gl.css'
import { easeBearing, type EngineState } from '../engine/engine.ts'
import { angleDiff, circleRing, type LatLon } from '../engine/geo.ts'
import { lightsToGeoJson, mergeLights, pointsToGeoJson } from '../engine/osm.ts'
import type { CheckpointSet, DecisionPoint, MapStyle, WalkLog } from '../engine/types.ts'
import { flagIcon, pinIcon } from './icons.tsx'
import { mapStyle, placesLayer } from './mapStyles.ts'

// MapLibre looks for its worker next to its own file, which no longer exists after bundling.
setWorkerUrl(workerUrl)

const STUDY_AREA: [number, number] = [24.105, 56.963]
const NO_POINTS: DecisionPoint[] = []
const NO_LIGHTS: LatLon[] = []
const LIGHT_PX = 3 // image pixels per screen pixel
const EMPTY: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] }

interface Props {
  /** Read on every frame, so sensor updates do not re-render the map component. */
  stateRef: RefObject<EngineState>
  mapStyle: MapStyle
  dark?: boolean
  /** Junction dots. Participants must never see them: they show where the map is about to rotate. */
  points?: DecisionPoint[]
  /** Traffic lights. Not for participants either. */
  lights?: LatLon[] | undefined
  places?: CheckpointSet | null
  visited?: ReadonlySet<string>
  track?: WalkLog | null
  follow: boolean
  /** Zoom when the first position arrives. */
  zoom: number
  /** Height covered by the panels, so the position is centred in what stays visible. */
  coveredTop?: number
  coveredBottom?: number
  onDrag: () => void
  onUserMove: (centre: LatLon, zoom: number) => void
}

export function MapView({
  stateRef, mapStyle: styleKind, dark = false, points = NO_POINTS, lights = NO_LIGHTS, places = null, visited, track = null, follow, zoom,
  coveredTop = 0, coveredBottom = 0, onDrag, onUserMove,
}: Props) {
  const box = useRef<HTMLDivElement>(null)
  const map = useRef<MapLibreMap | null>(null)
  const live = useRef({ follow, onDrag, onUserMove, points, lights, track, zoom, styleKind, dark })
  live.current = { follow, onDrag, onUserMove, points, lights, track, zoom, styleKind, dark }

  useEffect(() => {
    const m = new MapLibreMap({
      container: box.current!,
      style: mapStyle(live.current.styleKind, live.current.dark),
      center: STUDY_AREA,
      zoom: 15,
      dragRotate: false,
      pitchWithRotate: false,
      touchPitch: false,
      attributionControl: { compact: false },
    })
    map.current = m
    m.touchZoomRotate.disableRotation()
    m.keyboard.disableRotation()

    const el = document.createElement('div')
    el.className = 'puck'
    el.innerHTML = '<i class="cone"></i><i class="dot"></i>'
    const puck = new Marker({ element: el, rotationAlignment: 'map', pitchAlignment: 'map' })
    let puckShown = false

    m.on('load', () => {
      for (const id of ['accuracy', 'points', 'lights', 'track']) m.addSource(id, { type: 'geojson', data: EMPTY })
      m.addLayer({
        id: 'track-line', type: 'line', source: 'track', filter: ['==', '$type', 'LineString'],
        paint: { 'line-color': '#7c3aed', 'line-width': 3, 'line-opacity': 0.6 },
      })
      m.addLayer({
        id: 'accuracy', type: 'fill', source: 'accuracy',
        paint: { 'fill-color': '#0a6cff', 'fill-opacity': 0.12 },
      })
      m.addLayer({
        id: 'points', type: 'circle', source: 'points',
        paint: {
          'circle-radius': 6,
          'circle-color': ['match', ['get', 'kind'], 'path', '#1f9d4d', '#e8590c'],
          'circle-stroke-color': '#fff', 'circle-stroke-width': 2,
        },
      })
      m.addLayer({
        id: 'track-marks', type: 'circle', source: 'track', filter: ['==', '$type', 'Point'],
        paint: {
          'circle-radius': 7,
          // Hollow for a junction across the street.
          'circle-color': ['case', ['get', 'across'], '#fff', '#7c3aed'],
          'circle-stroke-color': ['case', ['get', 'across'], '#7c3aed', '#fff'], 'circle-stroke-width': 2,
        },
      })
      m.addImage('light', lightImage(), { pixelRatio: LIGHT_PX })
      m.addLayer({
        id: 'lights', type: 'symbol', source: 'lights',
        layout: { 'icon-image': 'light', 'icon-allow-overlap': true, 'icon-ignore-placement': true },
      })
      setData(m, 'lights', lightsToGeoJson(mergeLights(live.current.lights)))
      applyStyle(m, live.current.styleKind, live.current.dark) // it may have changed while loading
      setData(m, 'points', pointsToGeoJson(live.current.points))
      setData(m, 'track', trackGeoJson(live.current.track))
    })

    m.on('dragstart', () => live.current.onDrag())
    m.on('moveend', (e) => {
      if (!('originalEvent' in e) || !e.originalEvent) return // moved by the app, not the user
      const c = m.getCenter()
      live.current.onUserMove({ lat: c.lat, lon: c.lng }, m.getZoom())
    })

    // Moving the camera cancels a pinch in progress, so leave it alone while fingers are down.
    let touches = 0
    const onTouch = (e: TouchEvent) => (touches = e.touches.length)
    for (const n of ['touchstart', 'touchend', 'touchcancel'] as const) {
      box.current!.addEventListener(n, onTouch, { passive: true, capture: true })
    }

    let heading: number | null = null
    let centred = false
    let lastFix = ''
    let last = performance.now()
    let frame = 0
    const draw = (now: number) => {
      frame = requestAnimationFrame(draw)
      const dt = Math.min(0.5, (now - last) / 1000)
      last = now
      const s = stateRef.current
      if (s.lat === null || s.lon === null) return

      if (s.heading !== null) heading = heading === null ? s.heading : easeBearing(heading, s.heading, dt, 0.2)
      el.classList.toggle('no-heading', s.heading === null)
      el.classList.toggle('poor', s.poorGps)
      puck.setLngLat([s.lon, s.lat]).setRotation(heading ?? 0)
      if (!puckShown) {
        puck.addTo(m)
        puckShown = true
      }
      const fix = `${s.lat},${s.lon},${s.accuracy}`
      if (fix !== lastFix && m.getSource('accuracy')) {
        lastFix = fix
        setData(m, 'accuracy', {
          type: 'Feature', properties: {},
          geometry: { type: 'Polygon', coordinates: [circleRing({ lat: s.lat, lon: s.lon }, s.accuracy ?? 0)] },
        })
      }

      if (!live.current.follow || touches > 0 || m.isMoving()) return
      if (!centred) {
        centred = true
        m.jumpTo({ center: [s.lon, s.lat], zoom: live.current.zoom })
        return
      }
      const c = m.getCenter()
      const k = 1 - Math.exp(-dt / 0.3)
      const target = s.orientation === 'heading' ? (heading ?? 0) : 0
      const [dLon, dLat] = [s.lon - c.lng, s.lat - c.lat]
      const far = Math.hypot(dLon, dLat) > 0.01
      const still = Math.hypot(dLon, dLat) < 1e-7 && Math.abs(angleDiff(m.getBearing(), target)) < 0.1
      if (still) return
      m.jumpTo({
        center: far ? [s.lon, s.lat] : [c.lng + dLon * k, c.lat + dLat * k],
        bearing: easeBearing(m.getBearing(), target, dt),
      })
    }
    frame = requestAnimationFrame(draw)
    return () => {
      cancelAnimationFrame(frame)
      m.remove()
    }
  }, [stateRef])

  useEffect(() => setData(map.current, 'points', pointsToGeoJson(points)), [points])
  useEffect(() => setData(map.current, 'lights', lightsToGeoJson(mergeLights(lights))), [lights])
  useEffect(() => setData(map.current, 'track', trackGeoJson(track)), [track])

  useEffect(() => {
    const m = map.current
    if (m?.getSource('accuracy')) applyStyle(m, styleKind, dark)
  }, [styleKind, dark])

  useEffect(() => {
    map.current?.setPadding({ top: coveredTop, bottom: coveredBottom, left: 0, right: 0 })
  }, [coveredTop, coveredBottom])

  const visitedKey = visited ? [...visited].sort().join() : ''
  useEffect(() => {
    if (!places || !map.current) return
    const done = new Set(visitedKey.split(','))
    const markers = places.checkpoints.map((c) => {
      const el = document.createElement('div')
      el.className = done.has(c.id) ? 'pin visited' : 'pin'
      el.innerHTML = pinIcon(done.has(c.id))
      return new Marker({ element: el, anchor: 'bottom' }).setLngLat([c.lon, c.lat]).addTo(map.current!)
    })
    const el = document.createElement('div')
    el.className = 'start'
    el.innerHTML = flagIcon
    markers.push(new Marker({ element: el }).setLngLat([places.start.lon, places.start.lat]).addTo(map.current))
    return () => markers.forEach((marker) => marker.remove())
  }, [places, visitedKey])

  // While following, pinch and wheel zoom keep the position in the centre.
  useEffect(() => {
    const m = map.current
    if (!m) return
    const around = follow ? ({ around: 'center' } as const) : undefined
    m.scrollZoom.disable()
    m.scrollZoom.enable(around)
    m.touchZoomRotate.disable()
    m.touchZoomRotate.enable(around)
    m.touchZoomRotate.disableRotation()
  }, [follow])

  return <div ref={box} className="map" />
}

/** Changes labels and colours in place, because loading a new style would drop the route and the dots. */
function applyStyle(m: MapLibreMap, kind: MapStyle, dark: boolean): void {
  for (const layer of mapStyle('minimal', dark).layers) {
    for (const [name, value] of Object.entries(layer.paint ?? {})) {
      m.setPaintProperty(layer.id, name as Parameters<typeof m.setPaintProperty>[1], value)
    }
  }
  m.setPaintProperty('track-line', 'line-color', dark ? '#b79bff' : '#7c3aed')
  if (m.getLayer('places')) m.removeLayer('places')
  const layer = placesLayer(kind, dark)
  if (layer) m.addLayer(layer, 'track-line')
}

function setData(m: MapLibreMap | null, id: string, data: GeoJSON.GeoJSON): void {
  m?.getSource<GeoJSONSource>(id)?.setData(data)
}

/** A small traffic light, drawn here so that no image file is needed. */
function lightImage(): ImageData {
  const [w, h] = [11, 24]
  const canvas = document.createElement('canvas')
  canvas.width = w * LIGHT_PX
  canvas.height = h * LIGHT_PX
  const c = canvas.getContext('2d')!
  c.scale(LIGHT_PX, LIGHT_PX)
  c.fillStyle = '#fff'
  c.beginPath()
  c.roundRect(0, 0, w, h, 4)
  c.fill()
  c.fillStyle = '#2b2b30'
  c.beginPath()
  c.roundRect(1, 1, w - 2, h - 2, 3)
  c.fill()
  for (const [i, colour] of ['#ff5a4f', '#ffc53d', '#3ddc78'].entries()) {
    c.fillStyle = colour
    c.beginPath()
    c.arc(w / 2, 5.5 + i * 6.5, 2.4, 0, Math.PI * 2)
    c.fill()
  }
  return c.getImageData(0, 0, canvas.width, canvas.height)
}

/** The recorded route plus the places where the decision-point button was tapped. */
function trackGeoJson(log: WalkLog | null): GeoJSON.FeatureCollection {
  if (!log) return EMPTY
  const line: [number, number][] = []
  const features: GeoJSON.Feature[] = []
  for (const s of log.samples) {
    if (s.type === 'gps') line.push([s.lon, s.lat])
    else if (s.type === 'mark' && line.length) {
      features.push({
        type: 'Feature', properties: { across: s.across === true }, geometry: { type: 'Point', coordinates: line.at(-1)! },
      })
    }
  }
  if (line.length > 1) {
    features.push({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: line } })
  }
  return { type: 'FeatureCollection', features }
}
