import L from 'leaflet'
import './track-map.css'

// Consecutive chunks share one endpoint. Never bridge separate segments.
const stride = 255
const flag = L.divIcon({
  className: 'track-flag',
  iconSize: [44, 44],
  iconAnchor: [17, 38],
  html: '<svg viewBox="0 0 44 44" aria-hidden="true"><path d="M15 38V9H36L31 16L36 23H19V38Z" /></svg>',
})

export function trackMap(map, camera) {
  const color = getComputedStyle(map.getContainer()).getPropertyValue('--planned').trim()
  const ink = L.svg({ padding: 0.25 })
  const layers = L.layerGroup().addTo(map)
  const chunks = []
  let bounds, meridian

  // Keep each day's lines and flags on the same map copy at the date line.
  function position(lat, lon) {
    meridian ??= lon + 360 * Math.round((map.getCenter().lng - lon) / 360)
    return L.latLng(lat, lon + 360 * Math.round((meridian - lon) / 360))
  }

  function viewport() {
    const visible = map.getBounds().pad(0.3)
    for (const line of chunks) {
      const near = visible.intersects(line.getBounds())
      if (near && !layers.hasLayer(line)) layers.addLayer(line)
      if (!near && layers.hasLayer(line)) layers.removeLayer(line)
    }
  }
  map.on('moveend', viewport)

  function show(tracks, select) {
    layers.clearLayers()
    chunks.length = 0
    bounds = L.latLngBounds([])
    for (const track of tracks) {
      for (const segment of track.segments) {
        for (let i = 0; i < segment.length; i += stride) {
          const points = segment.slice(i, i + stride + 1).map(([lat, lon]) => position(lat, lon))
          if (points.length === 1) points.push(points[0])
          const line = L.polyline(points, {
            renderer: ink,
            className: 'track-line',
            color,
            weight: 3.75,
            interactive: false,
          })
          chunks.push(line)
          bounds.extend(line.getBounds())
          if (i + stride + 1 >= segment.length) break
        }
      }
      for (const mark of track.marks) {
        const point = position(mark.lat, mark.lon)
        bounds.extend(point)
        const title = mark.name || '风景点'
        const open = () => select(track, mark)
        const marker = L.marker(point, { icon: flag, title, riseOnHover: true })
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
    viewport()
  }

  function fit() {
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
    layers.clearLayers().remove()
    ink.remove()
    chunks.length = 0
  }
  return { show, fit, clear }
}
