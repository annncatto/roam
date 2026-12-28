import L from 'leaflet'
import { mapCamera, reveal } from './map-motion'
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
    fadeAnimation: false,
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
  const camera = mapCamera(map)
  const ink = L.svg({ padding: 0.35 })
  const routes = L.layerGroup().addTo(map),
    dots = L.layerGroup().addTo(map),
    metro = L.layerGroup().addTo(map)
  function offset() {
    return folded ? [0, 0] : phone() ? [0, Math.min(innerHeight * 0.2, 190)] : [-183, 0]
  }
  function center(point, zoom, animate = true) {
    const target = map.unproject(map.project(point, zoom).add(offset()), zoom)
    camera.go(target, zoom, animate)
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
    const a = L.point(50 - x * 2, metroVisible ? 145 : 110)
    const b = L.point(72, bottom)
    const z = Math.min(15, map.getBoundsZoom(bounds, false, a.add(b)))
    const sw = map.project(bounds.getSouthWest(), z)
    const ne = map.project(bounds.getNorthEast(), z)
    const target = sw.add(ne).add(b.subtract(a)).divideBy(2)
    camera.go(map.unproject(target, z), z)
  }
  // Leaflet already reprojects the paths it owns. Retain the layers that
  // are still visible instead of rebuilding an entire metro network per zoom.
  const railLayers = new WeakMap()
  function paintMetro() {
    if (!network || !metroVisible) {
      metro.clearLayers()
      return
    }
    const zoom = map.getZoom()
    const bounds = map.getBounds().pad(0.2)
    const used = legs[activeLeg]?.label?.split(' → ') || []
    const lines = new Map()
    const keep = new Set()
    const accent = activeLeg >= 0 || network.selected
    const railColor = (line) => (accent && line.color) || '#7d8494'
    const weight = accent ? (zoom >= 13 ? 2.8 : 2) : zoom >= 13 ? 1.45 : 1.15
    const opacity = accent ? 0.95 : route.length ? 0.63 : 0.76
    for (const line of network.lines) {
      if (activeLeg >= 0 && !used.includes(line.name)) continue
      lines.set(line.id, line)
      const color = railColor(line)
      let track = railLayers.get(line)
      if (!track) {
        track = L.polyline(line.paths, { color, interactive: false, weight, opacity })
        railLayers.set(line, track)
      }
      if (!bounds.intersects(track.getBounds())) continue
      if (
        track.options.color !== color ||
        track.options.weight !== weight ||
        track.options.opacity !== opacity
      )
        track.setStyle({ color, weight, opacity })
      if (!metro.hasLayer(track)) track.addTo(metro).bringToBack()
      keep.add(track)
    }
    const radius = accent ? (zoom >= 13 ? 4 : 2.4) : zoom >= 13 ? 2.8 : 2.1
    const ring = accent ? 1.6 : 1
    const permanent = zoom >= 15 && !tracing
    if (zoom >= 11.5)
      for (const p of network.stations) {
        if (!bounds.contains(ll(p))) continue
        const line = lines.get(p.lines.find((id) => lines.has(id)))
        if (!line) continue
        const color = railColor(line)
        let marker = railLayers.get(p)
        if (!marker) {
          marker = L.circleMarker(ll(p), {
            radius,
            color,
            weight: ring,
            fillColor: 'white',
            fillOpacity: 1,
            bubblingMouseEvents: false,
          })
          marker.on('click', () =>
            onPlace({
              ...p,
              kind: 'station',
              id: 'rail' + p.lat + ',' + p.lon,
              detail: p.lines.map((id) => network.lines.find((l) => l.id === id)?.name).join(' · '),
            }),
          )
          railLayers.set(p, marker)
        }
        if (marker.options.color !== color || marker.options.weight !== ring)
          marker.setStyle({ color, weight: ring })
        if (marker.getRadius() !== radius) marker.setRadius(radius)
        if (marker.getTooltip()?.options.permanent !== permanent)
          marker.unbindTooltip().bindTooltip(esc(p.name), {
            permanent,
            direction: 'bottom',
            offset: [0, 3],
            className: 'station-name',
          })
        if (!metro.hasLayer(marker)) marker.addTo(metro)
        keep.add(marker)
      }
    metro.eachLayer((layer) => {
      if (!keep.has(layer)) metro.removeLayer(layer)
    })
  }
  const markerCache = new WeakMap()
  const visibleMarkers = new Set()
  function marker(p, html, cls, z, callback) {
    const cached = markerCache.get(p)
    if (cached && cached.cls === cls && cached.z === z && dots.hasLayer(cached.m)) {
      if (cached.html !== html) {
        cached.m.getElement().innerHTML = html
        cached.html = html
      }
      cached.callback = callback
      visibleMarkers.add(cached.m)
      return
    }
    const item = { html, cls, z, callback }
    const m = L.marker(ll(p), {
      icon: L.divIcon({ html, className: 'point ' + cls, iconSize: [24, 24], iconAnchor: [12, 12] }),
      zIndexOffset: z,
      title: p.name,
      riseOnHover: true,
    })
      .addTo(dots)
      .on('click', () => item.callback())
    item.m = m
    markerCache.set(p, item)
    visibleMarkers.add(m)
    m.getElement().setAttribute('aria-label', p.name)
    if (cls === 'tiny') m.bindTooltip(esc(p.name), { direction: 'top', className: 'station-name' })
  }
  function paintPoints() {
    visibleMarkers.clear()
    buildPoints()
    dots.eachLayer((marker) => {
      if (!visibleMarkers.has(marker)) dots.removeLayer(marker)
    })
  }
  function buildPoints() {
    if (tracing) return
    const screen = (p) => map.latLngToContainerPoint(ll(p))
    const taken = [],
      occupied = []
    const bounds = map.getBounds().pad(0.25)
    const visible = (p) => bounds.contains(ll(p))
    const priority = (activeLeg < 0 ? route : route.slice(activeLeg, activeLeg + 2))
      .filter(visible)
      .map(screen)
    const reserve = (p) => {
      const { x, y } = screen(p),
        r = Math.min(86, p.name.length * 6 + 14)
      if (taken.some(([a, b, c]) => Math.abs(y - b) < 47 && Math.abs(x - a) < r + c)) return false
      // Muted stops never displace the labels of a focused pair.
      if (priority.some((pt) => Math.abs(pt.x - x) < r + 13 && Math.abs(pt.y - y + 27) < 23))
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
      const onScreen = visible(p)
      if (onScreen) occupied.push(screen(p))
      marker(
        p,
        `<div class="map-anchor" data-stops="${nums.map((n) => n - 1).join(' ')}" style="--day:${color}"><b>${p.visited ? icon('Check', 17) : nums.join('·')}</b>${onScreen && (taken.length < (phone() ? 3 : 5) || map.getZoom() >= 15) && reserve(p) ? '<strong>' + esc(name) + '</strong>' : ''}</div>`,
        (i === activeLeg + 1 && activeLeg >= 0) || focus === p ? 'planned focused' : 'planned',
        2200,
        () => onPlace(p, i),
      )
    }
    if (activeLeg >= 0) return
    const candidates = places.filter((p) => p.kind === 'spot').slice(0, 24)
    for (const p of focus ? [focus, ...candidates] : candidates) {
      if ((p.kind !== 'spot' && p !== focus) || plan.has(p.lat + ',' + p.lon)) continue
      if (!visible(p)) continue
      const pos = screen(p),
        busy = occupied.some((pt) => pt.distanceTo(pos) < (p === focus ? 2 : 25))
      if (busy) continue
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
  let lastStroke
  function paintRoute() {
    if (activeLeg < 0) lastStroke = null
    routes.clearLayers()
    function draw(leg, i) {
      const detailed = tracing || activeLeg === i
      const geometry = detailed ? leg.path || streets(route[i], route[i + 1], leg.mode) : null
      const path = geometry || [ll(route[i]), ll(route[i + 1])]
      const weight = detailed ? 3 : 1.5
      const pair = activeLeg === i && !!geometry
      const stroke = pair ? [i, leg.mode, route[i].id, route[i + 1].id].join(':') : null
      const style = pair ? { renderer: ink, noClip: true } : {}
      const casing = L.polyline(path, {
        ...style,
        color: 'white',
        opacity: 0.95,
        weight: weight + 2.4,
        interactive: false,
      }).addTo(routes)
      const line = L.polyline(path, {
        ...style,
        color,
        opacity: detailed ? 1 : 0.52,
        weight,
        dashArray: geometry ? null : detailed ? '6 5' : '2 5',
        interactive: false,
      }).addTo(routes)
      if (pair && stroke !== lastStroke) {
        reveal(casing)
        reveal(line)
      }
      lastStroke = stroke
    }
    if (activeLeg >= 0 && legs[activeLeg]) draw(legs[activeLeg], activeLeg)
    else legs.forEach(draw)
  }
  // Leaflet emits dragstart only on an actual drag, unlike movestart on fitBounds/setView.
  map.on('dragstart', onDrag)
  map.on('moveend', () => {
    paintMetro()
    if (tracing || activeLeg >= 0) paintRoute()
    paintPoints()
  })
  map.on('click', (e) => onBlank(e.latlng))
  return {
    drive(createLayer) {
      camera.interrupt()
      focus = null
      folded = true
      this.show([], [], [], null, null, false, -1, true)
      return createLayer(map, camera)
    },
    setFolded(value, follow = false) {
      const before = offset()
      folded = value
      if (!follow) return
      camera.shift(L.point(offset()).subtract(before))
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
    zoom: camera.zoomBy,
    remove() {
      map.remove()
    },
  }
}
