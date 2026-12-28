import L from 'leaflet'
import { lastFix } from './track.js'
import './track-map.css'

const blue = '#244cdc'
// Consecutive chunks share exactly one endpoint, but never across GPS gaps.
const stride = 255
const flag = L.divIcon({
  className: 'track-flag',
  iconSize: [44, 44],
  iconAnchor: [17, 38],
  html: '<svg viewBox="0 0 44 44" aria-hidden="true"><path d="M15 38V9H36L31 16L36 23H19V38Z" /></svg>',
})
const fix = L.divIcon({ className: 'track-fix', iconSize: [14, 14] })

export function trackMap(map, camera) {
  const ink = L.svg({ padding: 0.25 })
  const layers = L.layerGroup().addTo(map)
  const chunks = []
  const records = new Map()
  let active, locate, select, meridian

  // Longitude wraps at the date line. Keep the day's fixes and flags on
  // the same copy of the map, without modifying the stored GPS samples.
  function position(lat, lon) {
    meridian ??= lon + 360 * Math.round((map.getCenter().lng - lon) / 360)
    return L.latLng(lat, lon + 360 * Math.round((meridian - lon) / 360))
  }

  // Keep only nearby chunks mounted. Leaflet reprojects mounted paths at
  // the end of each camera move, even on same-zoom follow pans.
  function mount(line, bounds) {
    if (bounds.intersects(line.getBounds())) {
      if (!layers.hasLayer(line)) layers.addLayer(line)
    } else if (layers.hasLayer(line)) layers.removeLayer(line)
  }
  function viewport() {
    const bounds = map.getBounds().pad(0.3)
    for (const line of chunks) mount(line, bounds)
  }

  function append(track) {
    if (!records.has(track)) records.set(track, { segment: -1, marks: 0 })
    const state = records.get(track)
    const bounds = map.getBounds().pad(0.3)
    for (let i = Math.max(state.segment, 0); i < track.segments.length; i++) {
      const segment = track.segments[i]
      if (state.segment !== i) {
        state.segment = i
        state.start = 0
        state.tail = null
        state.length = 0
      }
      if (!segment.length) continue
      // Straight sections can replace the final fix without changing length.
      const [lat, lon] = segment.at(-1)
      if (state.length === segment.length && state.lat === lat && state.lon === lon) continue
      state.length = segment.length
      state.lat = lat
      state.lon = lon
      for (;;) {
        const points = segment
          .slice(state.start, state.start + stride + 1)
          .map(([lat, lon]) => position(lat, lon))
        // A round-ended zero-length stroke keeps an isolated fix visible.
        if (points.length === 1) points.push(points[0])
        if (!state.tail) {
          state.tail = L.polyline(points, {
            renderer: ink,
            className: 'track-line',
            color: blue,
            weight: 3.75,
            interactive: false,
          })
          chunks.push(state.tail)
        } else state.tail.setLatLngs(points)
        mount(state.tail, bounds)
        if (state.start + stride + 1 >= segment.length) break
        state.start += stride
        state.tail = null
      }
    }
    while (state.marks < track.marks.length) {
      const mark = track.marks[state.marks++]
      const title = mark.name || '风景点'
      const open = () => select?.(track, mark)
      const marker = L.marker(position(mark.lat, mark.lon), { icon: flag, title, riseOnHover: true })
        .on('click', open)
        .on('keydown', ({ originalEvent }) => {
          if (!['Enter', ' '].includes(originalEvent.key)) return
          L.DomEvent.stop(originalEvent)
          open()
        })
        .addTo(layers)
      marker.getElement().setAttribute('aria-label', title)
    }
  }

  function update(track, follow = false) {
    append(track)
    if (track !== active) return
    if (track.ended != null) {
      if (locate) layers.removeLayer(locate)
      locate = active = null
      return
    }
    const point = lastFix(track)
    if (!point) return
    const here = position(point[0], point[1])
    if (locate) locate.setLatLng(here)
    else
      locate = L.marker(here, {
        icon: fix,
        interactive: false,
        keyboard: false,
        zIndexOffset: 5000,
      }).addTo(layers)
    if (follow) camera.go(here, Math.max(15, map.getZoom()))
  }

  function fit() {
    const bounds = L.latLngBounds([])
    for (const line of chunks) bounds.extend(line.getBounds())
    for (const track of records.keys())
      for (const mark of track.marks) bounds.extend(position(mark.lat, mark.lon))
    if (locate) bounds.extend(locate.getLatLng())
    if (!bounds.isValid()) return
    const { x: w, y: h } = map.getSize()
    const side = Math.min(w * 0.15, 60)
    const a = L.point(side, Math.min(h * 0.28, 120))
    const b = L.point(side, Math.min(h * 0.3, 140))
    const z = Math.min(16, map.getBoundsZoom(bounds, false, a.add(b)))
    const sw = map.project(bounds.getSouthWest(), z)
    const ne = map.project(bounds.getNorthEast(), z)
    const center = sw.add(ne).add(b.subtract(a)).divideBy(2)
    camera.go(map.unproject(center, z), z)
  }

  function clear() {
    map.off('moveend', viewport)
    layers.clearLayers()
    ink.remove()
    records.clear()
    chunks.length = 0
    active = locate = select = meridian = null
  }

  function show(tracks, activeTrack, onMark) {
    clear()
    select = onMark
    active = activeTrack
    map.on('moveend', viewport)
    for (const track of tracks) if (track !== active) append(track)
    if (active) update(active)
  }
  return { show, update, fit, clear }
}
