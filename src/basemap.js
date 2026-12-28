import L from 'leaflet'
import { VectorTile } from '@mapbox/vector-tile'
import Pbf from 'pbf'
import { toast } from './ui'

let source
const credits =
  '<a href="https://openfreemap.org/">OpenFreeMap</a> · <a href="https://openmaptiles.org/">OpenMapTiles</a> · <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap</a>'
const greens = {
  wood: '#a7d7b4',
  grass: '#c0e3bc',
  forest: '#a7d7b4',
  park: '#c0e3bc',
  garden: '#c0e3bc',
  farmland: '#e6eac9',
  cemetery: '#d7e6c5',
  sand: '#ffe2a3',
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
  ctx.fillStyle = '#f6f3e9'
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
  for (const layer of ['landuse', 'landcover'])
    each(layer, (f, p, s) =>
      draw(
        f,
        s,
        greens[p.class] ||
          { residential: '#efede6', industrial: '#e9e6e0', hospital: '#fbe1de', school: '#f5e8d0' }[
            p.class
          ],
      ),
    )
  each('waterway', (f, p, s) => draw(f, s, '#94d3e9', 1.8))
  each('water', (f, p, s) => draw(f, s, '#92d4ed'))
  if (z >= 15) each('building', (f, p, s) => draw(f, s, '#e2ded4'))
  const roads = []
  each('transportation', (f, p, s) => {
    if (!streets[p.class] || p.subclass === 'subway' || (z < 13 && streets[p.class] < 1.1)) return
    roads.push([f, p, s, streets[p.class] * Math.max(0.56, Math.min(4, 2 ** ((z - 12) / 2)))])
  })
  roads.sort((a, b) => a[3] - b[3])
  for (const [f, p, s, w] of roads) if (w > 1.6) draw(f, s, '#d7d4cb', w + 1.4)
  for (const [f, p, s, w] of roads)
    draw(
      f,
      s,
      p.class === 'rail'
        ? '#c4bdb9'
        : p.brunnel === 'tunnel'
          ? '#e1ded6'
          : streets[p.class] >= 3
            ? '#ffd18d'
            : '#fff',
      w,
    )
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
      if (road && (z < 12 || streets[p.class] < (z < 15 ? 2 : 1.25))) return
      if (minor && (z < 14 || p.rank > z - 8)) return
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
        color: minor ? '#78847b' : road ? '#8c8379' : water ? '#3388aa' : '#6c7581',
      })
    })
}
function labels(map) {
  const layer = L.DomUtil.create('canvas', 'leaflet-zoom-hide', map.getPane('overlayPane'))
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
        const size = weight >= 3 ? 14 : 11
        ctx.font = (weight >= 3 ? 650 : 500) + ' ' + size + 'px sans-serif'
        const sw = ctx.measureText(name).width / 2
        const dx = Math.abs(Math.cos(angle) * sw) + 15,
          dy = Math.abs(Math.sin(angle) * sw) + 15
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
export function basemap(map) {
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
    maxNativeZoom: 15,
    minZoom: 3,
    attribution: credits,
    keepBuffer: 1,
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
        render(el, new VectorTile(new Pbf(new Uint8Array(bytes))), coords.z)
        done(null, el)
        update()
      })
      .catch(() => {
        if (!controller.signal.aborted) fallback()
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
}
