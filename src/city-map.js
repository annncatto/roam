import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { basemap } from './basemap'
import { esc, icon } from './ui'
export const symbol = (p) =>
  p.kind === 'station' ? 'TrainFront' : p.kind === 'hotel' ? 'BedDouble' : 'MapPin'
const ll = (p) => [p.lat, p.lon]
const phone = () => innerWidth <= 700
export function createMap(city, onPlace, onBlank, onDrag) {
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
    folded = false,
    tracing = false,
    activeLeg = -1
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
  const streets = basemap(map, () => {
    if (tracing || activeLeg >= 0) paintRoute()
  })
  function fit(index = -1) {
    if (!route.length) return overview()
    const points =
      index < 0
        ? tracing
          ? [...route.map(ll), ...legs.flatMap((leg) => leg.path || [])]
          : route.map(ll)
        : legs[index].path || [ll(route[index]), ll(route[index + 1])]
    const bounds = L.latLngBounds(points)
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
    const used = legs[activeLeg]?.label?.split(' → ') || []
    for (const line of network.lines) {
      if (activeLeg >= 0 && !used.includes(line.name)) continue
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
      if (
        activeLeg >= 0 &&
        !network.lines.some((line) => used.includes(line.name) && p.lines.includes(line.id))
      )
        continue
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
    if (tracing) return
    const screen = (p) => map.latLngToContainerPoint(ll(p))
    const taken = [],
      occupied = []
    const priority = activeLeg < 0 ? route : route.slice(activeLeg, activeLeg + 2)
    const reserve = (p) => {
      const { x, y } = screen(p),
        r = Math.min(86, p.name.length * 6 + 14)
      if (taken.some(([a, b, c]) => Math.abs(y - b) < 47 && Math.abs(x - a) < r + c)) return false
      // Muted stops never displace the labels of a focused pair.
      if (
        priority.some((stop) => {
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
        const entry = plan.get(key)
        if (i === activeLeg || i === activeLeg + 1) {
          entry.p = p
          entry.i = i
        }
        entry.nums.push(i + 1)
        return
      }
      plan.set(key, { p, nums: [i + 1], i })
    })
    for (const { p, nums, i } of plan.values()) {
      const name = p.kind === 'hotel' && p.name.length > 9 ? '住宿' : p.name
      if (activeLeg >= 0 && !nums.some((n) => n === activeLeg + 1 || n === activeLeg + 2)) continue
      occupied.push(screen(p))
      marker(
        p,
        `<div class="map-anchor" data-stops="${nums.map((n) => n - 1).join(' ')}" style="--day:${color}"><b>${p.visited ? icon('Check', 17) : nums.join('·')}</b>${(taken.length < (phone() ? 3 : 5) || map.getZoom() >= 15) && reserve(p) ? '<strong>' + esc(name) + '</strong>' : ''}</div>`,
        (i === activeLeg + 1 && activeLeg >= 0) || focus === p ? 'planned focused' : 'planned',
        2200,
        () => onPlace(p, i),
      )
    }
    if (activeLeg >= 0) return
    const candidates = places.filter((p) => p.kind === 'spot').slice(0, 24)
    for (const p of focus ? [focus, ...candidates] : candidates) {
      if ((p.kind !== 'spot' && p !== focus) || plan.has(p.lat + ',' + p.lon)) continue
      const pos = screen(p),
        busy = occupied.some((pt) => pt.distanceTo(pos) < (p === focus ? 2 : 25))
      if (busy || !map.getBounds().pad(0.25).contains(ll(p))) continue
      occupied.push(pos)
      const label =
        p === focus || ((taken.length < (phone() ? 5 : 9) || map.getZoom() >= 14) && reserve(p))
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
    function draw(leg, i) {
      const detailed = tracing || activeLeg === i
      const geometry = detailed ? leg.path || streets(route[i], route[i + 1], leg.mode) : null
      const path = geometry || [ll(route[i]), ll(route[i + 1])]
      const weight = detailed ? 3 : 1.5
      L.polyline(path, {
        color: 'white',
        opacity: 0.95,
        weight: weight + 2.4,
        interactive: false,
      }).addTo(routes)
      L.polyline(path, {
        color,
        opacity: detailed ? 1 : 0.52,
        weight,
        dashArray: geometry ? null : detailed ? '6 5' : '2 5',
        interactive: false,
      }).addTo(routes)
    }
    if (activeLeg >= 0 && legs[activeLeg]) draw(legs[activeLeg], activeLeg)
    else legs.forEach(draw)
  }
  // Leaflet emits dragstart only on an actual drag, unlike movestart on fitBounds/setView.
  map.on('dragstart', onDrag)
  map.on('moveend', () => {
    paintMetro()
    paintRoute()
    paintPoints()
  })
  map.on('click', (e) => onBlank(e.latlng))
  return {
    setFolded(value) {
      folded = value
    },
    show(points, path, segments, tint, rail, visible, selectedLeg, trace) {
      tracing = trace
      places = points
      route = path
      legs = segments
      color = tint
      network = rail
      metroVisible = visible
      activeLeg = selectedLeg ?? -1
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
    fitLeg: () => fit(activeLeg),
    overview,
    zoom: (d) => map.setZoom(map.getZoom() + d),
    remove() {
      map.remove()
    },
  }
}
