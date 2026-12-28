import L from 'leaflet'
import { VectorTile } from '@mapbox/vector-tile'
import Pbf from 'pbf'
import { toast } from './ui'

let source
const credits =
  '<a href="https://openfreemap.org/">OpenFreeMap</a> · <a href="https://openmaptiles.org/">OpenMapTiles</a> · <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap</a>'
const land = {
  residential: '#efefee',
  school: '#eeedf3',
  industrial: '#e8e9ee',
  hospital: '#f1edf2',
  wood: '#d9d8e6',
  grass: '#e4e3ed',
  forest: '#d9d8e6',
  park: '#e4e3ed',
  garden: '#e4e3ed',
  farmland: '#e9e9ef',
  cemetery: '#e0e0eb',
  sand: '#eeeef1',
}
const streets = {
  motorway: 4,
  trunk: 4,
  primary: 3,
  secondary: 2.4,
  tertiary: 1.8,
  minor: 1.25,
  service: 0.9,
  path: 0.75,
  track: 0.6,
  rail: 1,
}
function render(canvas, tile, z) {
  const ctx = canvas.getContext('2d')
  ctx.scale(canvas.width / 512, canvas.width / 512)
  ctx.fillStyle = '#f8f7f3'
  ctx.fillRect(0, 0, 512, 512)
  ctx.lineJoin = ctx.lineCap = 'round'
  const labels = (canvas.names = [])
  function each(k, fn) {
    const layer = tile.layers[k]
    for (let i = 0; i < (layer?.length || 0); i++) {
      const f = layer.feature(i)
      fn(f, f.properties, 512 / f.extent)
    }
  }
  function draw(f, scale, color, width) {
    if (!color) return
    ctx.beginPath()
    for (const line of f.loadGeometry()) {
      line.forEach(({ x, y }, i) =>
        i ? ctx.lineTo(x * scale, y * scale) : ctx.moveTo(x * scale, y * scale),
      )
    }
    if (width) {
      ctx.lineWidth = width
      ctx.strokeStyle = color
      ctx.stroke()
    } else {
      ctx.fillStyle = color
      ctx.fill('evenodd')
    }
  }
  for (const layer of ['landuse', 'landcover']) each(layer, (f, p, s) => draw(f, s, land[p.class]))
  each('waterway', (f, p, s) => draw(f, s, '#c2cfeb', 1.8))
  each('water', (f, p, s) => {
    draw(f, s, '#cdd8ef')
    // Ocean polygons extend into a tile buffer, leaving no frame around the tile.
    if (p.class === 'ocean') {
      ctx.strokeStyle = '#545968'
      ctx.lineWidth = z >= 15 ? 0.45 : 0.75
      ctx.stroke()
    }
  })
  if (z >= 15)
    each('building', (f, p, scale) => {
      // Offset the roof slightly to suggest height while keeping its footprint legible.
      const lift = Math.min(2, 0.55 + (Number(p.render_height) || 0) / 28)
      const roof = new Path2D()
      for (const ring of f.loadGeometry()) {
        ring.forEach(({ x, y }, i) =>
          i ? roof.lineTo(x * scale, y * scale) : roof.moveTo(x * scale, y * scale),
        )
        roof.closePath()
      }
      ctx.fillStyle = '#c1c4ce'
      ctx.fill(roof, 'evenodd')
      ctx.save()
      ctx.translate(-lift * 0.45, -lift)
      ctx.fillStyle = '#ededf1'
      ctx.fill(roof, 'evenodd')
      ctx.lineWidth = 0.45
      ctx.strokeStyle = '#abafb9'
      ctx.stroke(roof)
      ctx.restore()
    })
  // Show the street hierarchy progressively, keeping the overview clear for trip paths.
  const roads = []
  const minWidth = z <= 11 ? 3 : z <= 12 ? 2.4 : z <= 13 ? 1.8 : z <= 14 ? 1.25 : 0
  const widthScale = Math.max(0.45, Math.min(3, 0.74 * 2 ** ((z - 12) / 2)))
  each('transportation', (f, p, s) => {
    const width = streets[p.class]
    if (!width || p.subclass === 'subway' || width < minWidth) return
    roads.push([f, p, s, width * widthScale])
  })
  roads.sort((a, b) => a[3] - b[3])
  for (const [f, , s, w] of roads) if (w > 1.4) draw(f, s, '#dcdfe7', w + 1)
  for (const [f, p, s, w] of roads)
    draw(f, s, p.class === 'rail' ? '#c6c8d3' : p.brunnel === 'tunnel' ? '#e1e3eb' : '#fff', w)
  for (const k of ['place', 'water_name', 'transportation_name', 'poi'])
    each(k, (f, p, s) => {
      const name = p['name:zh-Hans'] || p['name:zh'] || p.name
      if (
        !name ||
        name.length > 25 ||
        p.class === 'city' ||
        p.class === 'country' ||
        p.class === 'state'
      )
        return
      const road = k === 'transportation_name',
        minor = k === 'poi',
        water = k === 'water_name'
      if (road && (z < 13 || !(streets[p.class] >= (z < 15 ? 3 : 1.8)))) return
      if (minor && (z < 16 || p.rank > 5)) return
      if (k === 'place' && z < 15 && (name.endsWith('街道') || p.class === 'neighbourhood')) return
      if (water && z < 13 && name.length <= 3) return
      const line = f.loadGeometry()[0]
      if (!line?.length) return
      const m = Math.floor(line.length / 2),
        { x, y } = line[m]
      if (x * s < 0 || y * s < 0 || x * s >= 512 || y * s >= 512) return
      let angle = 0
      if (road) {
        if (line.length < 2) return
        const a = line[m - 1],
          b = line[m]
        angle = Math.atan2(b.y - a.y, b.x - a.x)
        if (Math.abs(angle) > Math.PI / 2) angle += Math.PI
      }
      labels.push({
        x: x * s,
        y: y * s,
        name,
        angle,
        weight: minor ? 1 : road ? 2 : water ? 4 : 3,
        color: minor ? '#858792' : road ? '#868996' : water ? '#7586a6' : '#808391',
      })
    })
}
function labels(map) {
  const layer = L.DomUtil.create('canvas', 'leaflet-zoom-hide place-labels', map.getPane('overlayPane'))
  layer.style.cssText = 'position:absolute;pointer-events:none;z-index:0'
  let pending = 0
  function redraw(tiles) {
    cancelAnimationFrame(pending)
    pending = requestAnimationFrame(() => {
      const { x: w, y: h } = map.getSize(),
        ratio = Math.min(2, devicePixelRatio)
      layer.width = w * ratio
      layer.height = h * ratio
      layer.style.width = w + 'px'
      layer.style.height = h + 'px'
      L.DomUtil.setPosition(layer, map.containerPointToLayerPoint([0, 0]))
      const ctx = layer.getContext('2d')
      ctx.scale(ratio, ratio)
      const names = [],
        taken = [],
        seen = new Set()
      for (const { el, current, coords } of Object.values(tiles)) {
        if (!current || !el.names) continue
        const scale = map.getZoomScale(map.getZoom(), coords.z)
        const origin = map.project(map.getCenter()).subtract([w / 2, h / 2])
        for (const n of el.names)
          names.push({
            ...n,
            x: (coords.x * 512 + n.x) * scale - origin.x,
            y: (coords.y * 512 + n.y) * scale - origin.y,
          })
      }
      ctx.textBaseline = 'middle'
      ctx.textAlign = 'center'
      ctx.lineJoin = 'round'
      for (const { x, y, name, weight, color, angle } of names.sort((a, b) => b.weight - a.weight)) {
        if (seen.has(name) || x < 0 || x > w || y < 0 || y > h) continue
        const size = weight >= 3 ? 12 : 11
        ctx.font = (weight >= 3 ? 500 : 400) + ' ' + size + 'px sans-serif'
        const sw = ctx.measureText(name).width / 2
        const dx = Math.abs(Math.cos(angle) * sw) + 29,
          dy = Math.abs(Math.sin(angle) * sw) + 23
        if (taken.some(([a, b, c, d]) => Math.abs(x - a) < dx + c && Math.abs(y - b) < dy + d)) continue
        seen.add(name)
        taken.push([x, y, dx, dy])
        ctx.save()
        ctx.translate(x, y)
        ctx.rotate(angle)
        ctx.lineWidth = 3
        ctx.strokeStyle = '#ffffffc9'
        ctx.strokeText(name, 0, 0)
        ctx.fillStyle = color
        ctx.fillText(name, 0, 0)
        ctx.restore()
      }
    })
  }
  return {
    redraw,
    remove: () => {
      cancelAnimationFrame(pending)
      layer.remove()
    },
  }
}
// Spread the arrival burst over multiple frames while the globe is still animating.
function tileQueue(map) {
  const jobs = []
  let frame = 0
  function run() {
    const end = performance.now() + (document.body.classList.contains('depart') ? 3 : 8)
    do jobs.shift()()
    while (jobs.length && performance.now() < end)
    frame = jobs.length ? requestAnimationFrame(run) : 0
  }
  map.once('unload', () => {
    cancelAnimationFrame(frame)
    jobs.length = 0
  })
  return (task) => {
    jobs.push(task)
    if (!frame) frame = requestAnimationFrame(run)
  }
}
export function basemap(map, refresh) {
  const enqueue = tileQueue(map)
  let dead = false
  const names = labels(map)
  const fallback = () => {
    if (dead) return
    dead = true
    source = null
    map.off('moveend', update)
    map.removeLayer(layer)
    names.remove()
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      className: 'raster-fallback',
      attribution: credits.split(' · ').pop(),
    })
      .addTo(map)
      .once('tileerror', () => toast('底图加载失败，请检查网络'))
  }
  source ??= fetch('https://tiles.openfreemap.org/planet', { signal: AbortSignal.timeout(7500) })
    .then((r) => r.json())
    .then((x) => x.tiles[0])
  const layer = L.gridLayer({
    tileSize: 512,
    zIndex: 2,
    maxNativeZoom: 15,
    minZoom: 3,
    attribution: credits,
    keepBuffer: 0,
  })
  layer.createTile = (coords, done) => {
    const el = document.createElement('canvas')
    el.width = el.height = Math.round(512 * Math.min(devicePixelRatio, 2))
    const controller = (el.controller = new AbortController())
    source
      .then((url) =>
        fetch(L.Util.template(url, { ...coords, z: coords.z - 1 }), {
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12000)]),
        }),
      )
      .then((r) => {
        if (!r.ok) throw Error()
        return r.arrayBuffer()
      })
      .then((bytes) => {
        if (dead || controller.signal.aborted) return
        const vector = new VectorTile(new Pbf(new Uint8Array(bytes)))
        el.roads = { id: ++tileId, bytes, x: coords.x, y: coords.y, z: coords.z - 1 }
        enqueue(() => {
          if (dead || controller.signal.aborted) return
          try {
            render(el, vector, coords.z)
            done(null, el)
            update()
          } catch {
            fallback()
          }
        })
      })
      .catch((error) => {
        if (controller.signal.aborted || dead) return
        fallback()
      })
    return el
  }
  function update() {
    if (!dead) names.redraw(layer._tiles)
  }
  layer.on('tileunload', (e) => e.tile.controller?.abort())
  map.on('moveend', update)
  map.once('unload', () => {
    dead = true
    names.remove()
  })
  layer.addTo(map)
  layer.on('load', refresh)
  // One worker per open map. A redraw asks for all its legs synchronously,
  // so send them together and only include bytes for newly visible tiles.
  let worker,
    tileId = 0,
    generation = 0,
    moving = false,
    disabled = false
  let visible = [],
    sent = new Set(),
    jobs = []
  const paths = new Map()
  const startMove = () => {
    moving = true
  }
  const endMove = () => {
    moving = false
  }
  map.on('movestart', startMove)
  map.on('moveend', endMove)
  function dispose() {
    disabled = true
    worker?.terminate()
    map.off('movestart', startMove)
    map.off('moveend', endMove)
    visible = []
    jobs = []
    paths.clear()
    sent.clear()
  }
  layer.once('remove', dispose)

  function unavailable(event) {
    event?.preventDefault()
    dispose()
    if (!dead && !moving) refresh()
  }

  function flush() {
    if (disabled || dead || !jobs.length) return
    try {
      if (!worker) {
        worker = new Worker(new URL('./roads.worker.js', import.meta.url), { type: 'module' })
        worker.onerror = worker.onmessageerror = unavailable
        worker.onmessage = ({ data }) => {
          if (disabled || dead || data.generation !== generation) return
          for (const [key, path] of data.results) paths.set(key, path)
          if (!moving && !layer.isLoading() && data.results.some(([, path]) => path)) refresh()
        }
      }
      const message = { generation, jobs }
      if (visible.length !== sent.size || visible.some((t) => !sent.has(t.id))) {
        // Leaflet can reuse a buffered tile on the next pan. Leave its buffer intact.
        message.tiles = visible.map((t) => (sent.has(t.id) ? t.id : t))
        sent = new Set(visible.map((t) => t.id))
      }
      worker.postMessage(message)
      jobs = []
    } catch {
      unavailable()
    }
  }

  return (from, to, mode) => {
    if (
      dead ||
      disabled ||
      moving ||
      layer.isLoading() ||
      mode === 'metro' ||
      typeof Worker === 'undefined'
    )
      return null
    const tiles = Object.values(layer._tiles)
      .filter((t) => t.current && t.el.roads?.z >= 11)
      .map((t) => t.el.roads)
    if (!tiles.length) return null
    if (tiles.length !== visible.length || tiles.some((t, i) => visible[i] !== t)) {
      generation++
      visible = tiles
      paths.clear()
      jobs = []
    }
    const key = [mode, from.lat, from.lon, to.lat, to.lon].join(',')
    if (paths.has(key)) return paths.get(key)
    paths.set(key, null)
    if (!jobs.length) queueMicrotask(flush)
    jobs.push({ key, mode, a: { lat: from.lat, lon: from.lon }, b: { lat: to.lat, lon: to.lon } })
    return null
  }
}
