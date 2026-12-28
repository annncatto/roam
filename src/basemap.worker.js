import { VectorTile } from '@mapbox/vector-tile'
import Pbf from 'pbf'

const land = {
  residential: '#efefee',
  school: '#eeedf3',
  industrial: '#e8e9ee',
  hospital: '#f1edf2',
  wood: '#dad9de',
  grass: '#e5e4e7',
  forest: '#dad9de',
  park: '#e5e4e7',
  garden: '#e5e4e7',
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

// Leaflet uses a 512 px grid. Above z15, several display tiles share one
// source tile. Read just the bounds once, then decode only intersecting shapes.
function bounds(layer) {
  if (!layer.boxes) {
    const boxes = (layer.boxes = new Int32Array(layer.length * 4))
    for (let i = 0; i < layer.length; i++) boxes.set(layer.feature(i).bbox(), 4 * i)
  }
  return layer.boxes
}

function render(canvas, tile, { z, factor, dx, dy }) {
  const ctx = canvas.getContext('2d')
  const ratio = canvas.width / 512
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
  ctx.fillStyle = '#f8f7f3'
  ctx.fillRect(0, 0, 512, 512)
  ctx.lineJoin = ctx.lineCap = 'round'
  const labels = []
  ctx.translate(-dx, -dy)
  function each(k, fn) {
    const layer = tile.layers[k]
    if (!layer) return
    const scale = (512 * factor) / layer.extent
    // Include strokes, raised roofs and features crossing a child tile edge.
    const boxes = factor > 1 && bounds(layer)
    for (let i = 0; i < layer.length; i++) {
      const j = i * 4
      if (
        boxes &&
        (boxes[j] * scale > dx + 520 ||
          boxes[j + 1] * scale > dy + 520 ||
          boxes[j + 2] * scale < dx - 8 ||
          boxes[j + 3] * scale < dy - 8)
      )
        continue
      const f = layer.feature(i)
      fn(f, f.properties, scale)
    }
  }
  function path(f, scale, target = ctx) {
    for (const line of f.loadGeometry()) {
      line.forEach(({ x, y }, i) =>
        i ? target.lineTo(x * scale, y * scale) : target.moveTo(x * scale, y * scale),
      )
      if (f.type === 3) target.closePath()
    }
    return target
  }
  function draw(f, scale, color, width) {
    if (!color) return
    ctx.beginPath()
    path(f, scale)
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
  each('waterway', (f, p, s) => draw(f, s, '#c8cdd7', 1.8))
  each('water', (f, p, s) => {
    draw(f, s, '#d3d7df')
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
      const roof = path(f, scale, new Path2D())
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
    const color = p.class === 'rail' ? '#c6c8d3' : p.brunnel === 'tunnel' ? '#e1e3eb' : '#fff'
    roads.push({ line: path(f, s, new Path2D()), color, width: width * widthScale })
  })
  roads.sort((a, b) => a.width - b.width)
  ctx.strokeStyle = '#dcdfe7'
  for (const { line, width } of roads) {
    if (width <= 1.4) continue
    ctx.lineWidth = width + 1
    ctx.stroke(line)
  }
  for (const { line, color, width } of roads) {
    ctx.lineWidth = width
    ctx.strokeStyle = color
    ctx.stroke(line)
  }
  const textLayers = ['place', 'water_name']
  if (z >= 14) textLayers.push('transportation_name')
  if (z >= 16) textLayers.push('poi')
  for (const k of textLayers)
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
      if (road && !(streets[p.class] >= (z < 15 ? 3 : 1.8))) return
      if (minor && p.rank > 5) return
      if (k === 'place' && z < 15 && (name.endsWith('街道') || p.class === 'neighbourhood')) return
      if (k === 'place' && z < 13 && ['hamlet', 'village'].includes(p.class)) return
      if (water && z < 13 && name.length <= 3) return
      const line = f.loadGeometry()[0]
      if (!line?.length) return
      const m = Math.floor(line.length / 2),
        { x, y } = line[m]
      const left = x * s - dx,
        top = y * s - dy
      if (left < 0 || top < 0 || left >= 512 || top >= 512) return
      let angle = 0
      if (road) {
        if (line.length < 2) return
        const a = line[m - 1],
          b = line[m]
        angle = Math.atan2(b.y - a.y, b.x - a.x)
        if (Math.abs(angle) > Math.PI / 2) angle += Math.PI
      }
      labels.push({
        x: left,
        y: top,
        name,
        angle,
        weight: minor ? 1 : road ? 2 : water ? 4 : 3,
        color: minor ? '#858792' : road ? '#868996' : water ? '#7586a6' : '#808391',
      })
    })
  return labels
}

const sources = new Map()
let canvas
self.onmessage = ({ data }) => {
  const { id, bytes, size } = data
  if (data.release) {
    sources.delete(id)
    return
  }
  if (bytes) sources.set(id, new VectorTile(new Pbf(new Uint8Array(bytes))))
  if (canvas?.width !== size) canvas = new OffscreenCanvas(size, size)
  const names = render(canvas, sources.get(id), data)
  const bitmap = canvas.transferToImageBitmap()
  self.postMessage({ bitmap, names }, [bitmap])
}
