import { type RefObject, useEffect, useRef } from 'react'
import { type GeoJSONSource, Map as MapLibreMap, Marker, setWorkerUrl } from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import 'maplibre-gl/dist/maplibre-gl.css'
import { easeBearing, type EngineState } from '../engine/engine.ts'
import { angleDiff, circleRing, type LatLon } from '../engine/geo.ts'
import { pointsToGeoJson } from '../engine/osm.ts'
import type { DecisionPoint, WalkLog } from '../engine/types.ts'

// MapLibre looks for its worker next to its own file, which no longer exists after bundling.
setWorkerUrl(workerUrl)

const STYLE = 'https://tiles.openfreemap.org/styles/liberty'
const STUDY_AREA: [number, number] = [24.105, 56.963]
const EMPTY: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] }

interface Props {
  /** Read on every frame, so sensor updates do not re-render the map component. */
  stateRef: RefObject<EngineState>
  points: DecisionPoint[]
  track: WalkLog | null
  follow: boolean
  onDrag: () => void
  onUserMove: (centre: LatLon, zoom: number) => void
}

export function MapView({ stateRef, points, track, follow, onDrag, onUserMove }: Props) {
  const box = useRef<HTMLDivElement>(null)
  const map = useRef<MapLibreMap | null>(null)
  const live = useRef({ follow, onDrag, onUserMove, points, track })
  live.current = { follow, onDrag, onUserMove, points, track }

  useEffect(() => {
    const m = new MapLibreMap({
      container: box.current!,
      style: STYLE,
      center: STUDY_AREA,
      zoom: 15,
      dragRotate: false,
      pitchWithRotate: false,
      touchPitch: false,
      attributionControl: { compact: true },
    })
    map.current = m
    m.touchZoomRotate.disableRotation()
    m.keyboard.disableRotation()

    const el = document.createElement('div')
    el.className = 'puck'
    el.innerHTML = '<div class="puck-arrow"></div><div class="puck-dot"></div>'
    const puck = new Marker({ element: el, rotationAlignment: 'map', pitchAlignment: 'map' })
    let puckShown = false

    m.on('load', () => {
      for (const id of ['accuracy', 'points', 'track']) m.addSource(id, { type: 'geojson', data: EMPTY })
      m.addLayer({
        id: 'track-line', type: 'line', source: 'track', filter: ['==', '$type', 'LineString'],
        paint: { 'line-color': '#7c3aed', 'line-width': 3, 'line-opacity': 0.6 },
      })
      m.addLayer({
        id: 'accuracy', type: 'fill', source: 'accuracy',
        paint: { 'fill-color': '#2563eb', 'fill-opacity': 0.15 },
      })
      m.addLayer({
        id: 'points', type: 'circle', source: 'points',
        paint: {
          'circle-radius': 5,
          'circle-color': ['match', ['get', 'kind'], 'path', '#16a34a', '#ea580c'],
          'circle-stroke-color': '#fff', 'circle-stroke-width': 1.5,
        },
      })
      m.addLayer({
        id: 'track-marks', type: 'circle', source: 'track', filter: ['==', '$type', 'Point'],
        paint: {
          'circle-radius': 7, 'circle-color': '#7c3aed',
          'circle-stroke-color': '#fff', 'circle-stroke-width': 2,
        },
      })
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
        m.jumpTo({ center: [s.lon, s.lat], zoom: 17 })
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
  useEffect(() => setData(map.current, 'track', trackGeoJson(track)), [track])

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

function setData(m: MapLibreMap | null, id: string, data: GeoJSON.GeoJSON): void {
  m?.getSource<GeoJSONSource>(id)?.setData(data)
}

/** The recorded route plus the places where the decision-point button was tapped. */
function trackGeoJson(log: WalkLog | null): GeoJSON.FeatureCollection {
  if (!log) return EMPTY
  const line: [number, number][] = []
  const features: GeoJSON.Feature[] = []
  for (const s of log.samples) {
    if (s.type === 'gps') line.push([s.lon, s.lat])
    else if (s.type === 'mark' && line.length) {
      features.push({ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: line.at(-1)! } })
    }
  }
  if (line.length > 1) {
    features.push({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: line } })
  }
  return { type: 'FeatureCollection', features }
}
