import L from 'leaflet'
import { mapCamera, reveal } from './map-motion'
import 'leaflet/dist/leaflet.css'
import './spot-dots.css'
import { basemap } from './basemap'
import { cityExtent } from './city-extent'
import { esc, icon } from './ui'
export const symbol = (p) =>
  p.kind === 'station' ? 'TrainFront' : p.kind === 'hotel' ? 'BedDouble' : 'MapPin'
const ll = (p) => [p.lat, p.lon]
const phone = () => innerWidth <= 700
export function createMap(city, onPlace, onBlank, onDrag, onStreet) {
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
  const palette = getComputedStyle(map.getContainer())
  const choosing = palette.getPropertyValue('--choosing').trim()
  const planned = palette.getPropertyValue('--planned').trim()
  let places = [],
    quietDots = false,
    pending = [],
    route = [],
    legs = [],
    network,
    metroVisible = false,
    focus,
    folded = false,
    tracing = false,
    routeColor = planned,
    pair = null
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
  // Additions keep the current scale. Only reveal a pin outside the clear
  // part of the viewport, taking the card's actual dragged position into account.
  function include(point) {
    const { to, zoom } = camera.view()
    const { x: w, y: h } = map.getSize()
    const p = map
      .project(ll(point), zoom)
      .subtract(map.project(to, zoom))
      .add([w / 2, h / 2])
    const clamp = (n, min, max) => Math.max(min, Math.min(n, max))
    const right = w - (phone() ? 70 : 48)
    const top = Math.min(h / 3, metroVisible ? 160 : 118)
    let x = clamp(p.x, 46, right)
    let y = clamp(p.y, top, h - 56)
    const card = document.querySelector('#card:not([hidden])')?.getBoundingClientRect()
    if (card && x > card.left - 36 && x < card.right + 36 && y > card.top - 26 && y < card.bottom + 46) {
      const candidates = [
        [card.right + 42, y],
        [card.left - 42, y],
        [x, card.top - 32],
        [x, card.bottom + 52],
      ].filter(([a, b]) => a >= 35 && a <= w - 34 && b >= top - 30 && b <= h - 30)
      const distance = ([a, b]) => Math.hypot(a - p.x, b - p.y)
      if (candidates.length) [x, y] = candidates.sort((a, b) => distance(a) - distance(b))[0]
    }
    if (Math.abs(x - p.x) > 1 || Math.abs(y - p.y) > 1) camera.shift([p.x - x, p.y - y])
  }
  overview(false)
  const extent = cityExtent(map, camera, overview)
  function needsRoads() {
    return pair
      ? !pair.straight && !pair.leg.path
      : legs.some((leg) => (tracing || leg.road) && !leg.path)
  }
  const streets = basemap(map, () => {
    if (needsRoads()) paintRoute()
  })
  function fit(selected) {
    if (!route.length) return overview()
    const points = selected
      ? (!selected.straight && selected.leg.path) || [ll(route[selected.start]), ll(route[selected.end])]
      : [...route.map(ll), ...legs.flatMap((leg) => ((tracing || leg.road) && leg.path) || [])]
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
    const used = pair?.leg.label?.split(' → ') || []
    const lines = new Map()
    const keep = new Set()
    const accent = pair || network.selected
    const railColor = (line) => (pair ? '#9496a0' : accent && line.color) || '#7d8494'
    const weight = accent ? (zoom >= 13 ? 2.8 : 2) : zoom >= 13 ? 1.45 : 1.15
    const opacity = pair ? 0.52 : accent ? 0.95 : route.length ? 0.63 : 0.76
    for (const line of network.lines) {
      if (pair && !used.includes(line.name)) continue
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
  const queuedCache = new WeakMap()
  const visibleMarkers = new Set()
  function marker(p, html, cls, z, callback) {
    const cache = cls === 'queued' ? queuedCache : markerCache
    const cached = cache.get(p)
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
    const tooltip = cls === 'tiny' || cls === 'queued'
    const m = L.marker(ll(p), {
      icon: L.divIcon({ html, className: 'point ' + cls, iconSize: [24, 24], iconAnchor: [12, 12] }),
      zIndexOffset: z,
      title: tooltip ? '' : p.name,
      riseOnHover: true,
    })
      .addTo(dots)
      .on('click', () => item.callback())
    item.m = m
    cache.set(p, item)
    visibleMarkers.add(m)
    m.getElement().setAttribute('aria-label', p.name)
    if (tooltip) m.bindTooltip(esc(p.name), { direction: 'top', className: 'station-name' })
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
    const taken = []
    const viewport = map.getBounds()
    const bounds = viewport.pad(0.25)
    const visible = (p) => bounds.contains(ll(p))
    const priority = pair ? [route[pair.start], route[pair.end]] : route.concat(pending)
    const occupied = priority.filter(visible).map(screen)
    const reserve = (p) => {
      const { x, y } = screen(p),
        r = Math.min(86, p.name.length * 6 + 14)
      if (taken.some(([a, b, c]) => Math.abs(y - b) < 47 && Math.abs(x - a) < r + c)) return false
      if (occupied.some((pt) => Math.abs(pt.x - x) < r + 13 && Math.abs(pt.y - y + 27) < 23))
        return false
      taken.push([x, y, r])
      return true
    }
    const plan = new Map()
    route.forEach((p, i) => {
      if (pair && i !== pair.start && i !== pair.end) return
      const key = p.lat + ',' + p.lon
      if (plan.has(key)) {
        const entry = plan.get(key)
        if (i === pair?.end) {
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
      const onScreen = visible(p)
      marker(
        p,
        `<div class="map-anchor" data-stops="${nums.map((n) => n - 1).join(' ')}"><b>${p.visited ? icon('Check', 17) : nums.join('·')}</b>${onScreen && (taken.length < (phone() ? 3 : 5) || map.getZoom() >= 15) && reserve(p) ? '<strong>' + esc(name) + '</strong>' : ''}</div>`,
        i === pair?.end || focus === p ? 'planned focused' : 'planned',
        2200,
        () => onPlace(p, i),
      )
    }
    if (pair) return
    pending.forEach((p, i) =>
      marker(p, `<div class="map-anchor"><b>${i + 1}</b></div>`, 'queued', 2600, () => onPlace(p)),
    )
    // Apply the density limit only after removing offscreen and obscured
    // landmarks. Panning can reveal places near the end of the catalogue.
    const selected = quietDots ? null : focus
    const mobile = phone()
    const gap = mobile ? 30 : 26
    let remaining = mobile ? 20 : 36
    for (const p of selected ? [selected, ...places] : places) {
      if (p.kind !== 'spot' && p !== selected) continue
      if (!viewport.contains(ll(p)) || plan.has(p.lat + ',' + p.lon)) continue
      const pos = screen(p)
      if (occupied.some((pt) => Math.abs(pt.x - pos.x) < gap && Math.abs(pt.y - pos.y) < gap)) continue
      if (taken.some(([x, y, r]) => Math.abs(pos.x - x) < r + 10 && Math.abs(pos.y - y + 23) < 25))
        continue
      occupied.push(pos)
      const label = !quietDots && (p === selected || (taken.length < (mobile ? 5 : 9) && reserve(p)))
      marker(
        p,
        `<div class="map-anchor"><b></b>${label ? '<strong>' + esc(p.name) + '</strong>' : ''}</div>`,
        (label ? 'named' : 'tiny') + (p === selected ? ' focused' : ''),
        p === selected ? 3000 : label ? 950 : 0,
        () => onPlace(p),
      )
      if (!--remaining) break
    }
  }
  let lastStroke
  function paintRoute() {
    if (!pair) lastStroke = null
    routes.clearLayers()
    function draw(leg, i, end = i + 1) {
      const a = route[i],
        b = route[end]
      const detailed = pair ? !pair.straight : tracing || leg.road
      const geometry = detailed && (leg.path || streets(a, b, leg.mode))
      if (geometry && !leg.path && (leg.road || pair)) onStreet(leg, i, end, geometry)
      const path = geometry || [ll(a), ll(b)]
      const stroke = pair && geometry ? [i, end, leg.mode, a.id, b.id].join(':') : null
      const weight = geometry ? (pair || tracing ? 3.2 : 2.6) : pair ? 2 : 1.6
      const style = geometry && !tracing ? { renderer: ink, noClip: !!pair } : {}
      const casing = L.polyline(path, {
        ...style,
        color: 'white',
        opacity: 0.92,
        weight: weight + 2.2,
        interactive: false,
      }).addTo(routes)
      const line = L.polyline(path, {
        ...style,
        className: geometry ? 'leg-road' : 'leg-line',
        color: routeColor,
        opacity: geometry ? 1 : detailed ? 0.42 : pair ? 0.96 : 0.73,
        weight,
        dashArray: geometry ? null : detailed ? '2 6' : '5 5',
        interactive: false,
      }).addTo(routes)
      if (geometry && !tracing) line.getElement().dataset.leg = i
      if (stroke && stroke !== lastStroke) {
        reveal(casing)
        reveal(line)
      }
      lastStroke = stroke
    }
    if (pair) draw(pair.leg, pair.start, pair.end)
    else legs.forEach((leg, i) => draw(leg, i))
  }
  // Leaflet emits dragstart only on an actual drag, unlike movestart on fitBounds/setView.
  map.on('dragstart', onDrag)
  map.on('moveend', () => {
    paintMetro()
    if (needsRoads()) paintRoute()
    paintPoints()
  })
  map.on('click', (e) => onBlank(e.latlng))
  return {
    drive(createLayer) {
      camera.interrupt()
      focus = null
      folded = true
      this.show({ trace: true })
      return createLayer(map, camera)
    },
    setFolded(value, follow = false) {
      const before = offset()
      folded = value
      if (!follow) return
      camera.shift(L.point(offset()).subtract(before))
    },
    show({
      points = [],
      path = [],
      segments = [],
      rail,
      visible,
      selection,
      trace,
      selecting,
      quiet = false,
      queued = [],
    }) {
      routeColor = selecting ? choosing : planned
      tracing = trace
      places = points
      quietDots = quiet
      pending = queued
      route = path
      legs = segments
      network = rail
      metroVisible = visible
      pair = selection
      paintMetro()
      paintRoute()
      paintPoints()
    },
    setQueued(points) {
      pending = points
      if (!pair && !tracing) paintPoints()
    },
    focus(p) {
      focus = p
      paintPoints()
      if (p) include(p)
    },
    include,
    snapshot: camera.view,
    restore: ({ to, zoom }) => camera.go(to, zoom),
    fit,
    fitLeg: () => fit(pair),
    ...extent,
    remove() {
      map.remove()
    },
  }
}
