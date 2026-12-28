import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { basemap } from './basemap'
import { esc, icon } from './ui'
export const symbol = (p) =>
  p.kind === 'station' ? 'TrainFront' : p.kind === 'hotel' ? 'BedDouble' : 'MapPin'
const ll = (p) => [p.lat, p.lon]
const phone = () => innerWidth <= 700
export function createMap(city, onPlace, onBlank) {
  const map = L.map('map', {
    zoomAnimation: false,
    zoomControl: false,
    minZoom: 3,
    maxZoom: 19,
    attributionControl: true,
    preferCanvas: true,
    zoomSnap: 0.5,
  })
  map.attributionControl.setPrefix(false)
  let places = [],
    route = [],
    legs = [],
    network,
    metroVisible = false,
    color,
    focus,
    folded = false
  const routes = L.layerGroup().addTo(map),
    dots = L.layerGroup().addTo(map),
    metro = L.layerGroup().addTo(map)
  function offset() {
    return folded ? [0, 0] : phone() ? [0, Math.min(innerHeight * 0.2, 190)] : [-183, 0]
  }
  function center(point, zoom, animate = true) {
    const target = map.unproject(map.project(point, zoom).add(offset()), zoom)
    map.setView(target, zoom, { animate, duration: 0.4 })
  }
  function overview(animate = true) {
    center(ll(city), city.zoom || 12, animate)
  }
  overview(false)
  basemap(map)
  function fit() {
    if (!route.length) return overview()
    const bounds = L.latLngBounds(route.map(ll))
    const [x, y] = offset()
    const bottom =
      phone() && !folded
        ? Math.min(innerHeight * 0.62, (document.querySelector('#card')?.offsetHeight || y * 2) + 44)
        : 70
    map.fitBounds(bounds, {
      maxZoom: 15,
      paddingTopLeft: [50 - x * 2, metroVisible ? 145 : 110],
      paddingBottomRight: [72, bottom],
      animate: false,
    })
  }
  function paintMetro() {
    metro.clearLayers()
    if (!network || !metroVisible) return
    const zoom = map.getZoom()
    for (const line of network.lines) {
      L.polyline(line.paths, {
        weight: zoom >= 13 ? 2.8 : 2,
        color: line.color,
        opacity: network.lines.length === 1 ? 0.95 : route.length ? 0.48 : 0.77,
        interactive: false,
      })
        .addTo(metro)
        .bringToBack()
    }
    if (zoom < 11.5) return
    const bounds = map.getBounds().pad(0.2)
    for (const p of network.stations) {
      if (!bounds.contains(ll(p))) continue
      const marker = L.circleMarker(ll(p), {
        radius: zoom >= 13 ? 4 : 2.4,
        color: network.lines.find((l) => l.id === p.lines[0])?.color || '#32485c',
        weight: 1.6,
        fillColor: 'white',
        fillOpacity: 1,
        bubblingMouseEvents: false,
      }).addTo(metro)
      marker.bindTooltip(esc(p.name), {
        permanent: zoom >= 15,
        direction: 'bottom',
        offset: [0, 3],
        className: 'station-name',
      })
      marker.on('click', () =>
        onPlace({
          ...p,
          kind: 'station',
          id: 'rail' + p.lat + ',' + p.lon,
          detail: p.lines.map((id) => network.lines.find((l) => l.id === id)?.name).join(' · '),
        }),
      )
    }
  }
  function marker(p, html, cls, z, callback) {
    const m = L.marker(ll(p), {
      icon: L.divIcon({ html, className: 'point ' + cls, iconSize: [24, 24], iconAnchor: [12, 12] }),
      zIndexOffset: z,
      title: p.name,
      riseOnHover: true,
    })
      .addTo(dots)
      .on('click', callback)
    m.getElement().setAttribute('aria-label', p.name)
    if (cls === 'tiny') m.bindTooltip(esc(p.name), { direction: 'top', className: 'station-name' })
  }
  function paintPoints() {
    dots.clearLayers()
    const screen = (p) => map.latLngToContainerPoint(ll(p))
    const taken = [],
      occupied = []
    const reserve = (p) => {
      const { x, y } = screen(p),
        r = Math.min(86, p.name.length * 6 + 14)
      if (taken.some(([a, b, c]) => Math.abs(y - b) < 47 && Math.abs(x - a) < r + c)) return false
      // Leave room for every numbered stop, including those painted later.
      if (
        route.some((stop) => {
          const pt = screen(stop)
          return Math.abs(pt.x - x) < r + 13 && Math.abs(pt.y - y + 27) < 23
        })
      )
        return false
      taken.push([x, y, r])
      return true
    }
    const plan = new Map()
    route.forEach((p, i) => {
      const key = p.lat + ',' + p.lon
      if (plan.has(key)) {
        plan.get(key).nums.push(i + 1)
        return
      }
      plan.set(key, { p, nums: [i + 1], i })
    })
    for (const { p, nums, i } of plan.values()) {
      occupied.push(screen(p))
      marker(
        p,
        `<div class="map-anchor" style="--day:${color}"><b>${p.visited ? icon('Check', 17) : nums.join('·')}</b>${reserve(p) ? '<strong>' + esc(p.name) + '</strong>' : ''}</div>`,
        'planned',
        2200,
        () => onPlace(p, i),
      )
    }
    for (const p of focus ? [focus, ...places] : places) {
      if ((p.kind !== 'spot' && p !== focus) || plan.has(p.lat + ',' + p.lon)) continue
      const pos = screen(p),
        busy = occupied.some((pt) => pt.distanceTo(pos) < (p === focus ? 2 : 25))
      if (busy || !map.getBounds().pad(0.25).contains(ll(p))) continue
      occupied.push(pos)
      const label = p === focus || ((!route.length || map.getZoom() >= 14) && reserve(p))
      marker(
        p,
        `<div class="map-anchor"><b></b>${label ? '<strong>' + esc(p.name) + '</strong>' : ''}</div>`,
        (label ? 'named' : 'tiny') + (p === focus ? ' focused' : ''),
        p === focus ? 3000 : label ? 950 : 0,
        () => onPlace(p),
      )
    }
  }
  function paintRoute() {
    routes.clearLayers()
    legs.forEach((leg, i) => {
      const path = leg.path || [ll(route[i]), ll(route[i + 1])]
      L.polyline(path, { color: 'white', opacity: 0.95, weight: 5.5, interactive: false }).addTo(routes)
      L.polyline(path, {
        color,
        opacity: 1,
        weight: 3.1,
        dashArray: leg.path ? null : '6 5',
        interactive: false,
      }).addTo(routes)
    })
  }
  map.on('moveend', () => {
    paintMetro()
    paintRoute()
    paintPoints()
  })
  map.on('click', (e) => onBlank(e.latlng))
  return {
    show(points, path, segments, tint, rail, visible, collapsed) {
      places = points
      route = path
      legs = segments
      color = tint
      network = rail
      metroVisible = visible
      folded = collapsed
      paintMetro()
      paintRoute()
      paintPoints()
    },
    focus(p) {
      focus = p
      paintPoints()
      if (p) center(ll(p), Math.max(map.getZoom(), 14.5))
    },
    fit,
    overview,
    zoom: (d) => map.setZoom(map.getZoom() + d),
    remove() {
      map.remove()
    },
  }
}
