import { geoContains, geoProjection, geoPath } from 'd3-geo'
import { land, borders, countries, candidates, rankCities } from './world'
import { $ } from './ui'

const clamp = (x, low, high) => Math.max(low, Math.min(high, x))
const wrap = (x) => x - Math.floor(x + 0.5)
const overview = ['东京', '巴黎', '洛杉矶', '开普敦', '悉尼', '利马']
const palettes = [
  ['#929b89', '#697363'],
  ['#757e8b', '#4e5664'],
  ['#c5c6c2', '#8d9397'],
]

// One projected world, in turns. Dragging and pinching only transform cached paths.
// Miller cylindrical keeps high latitudes legible without stretching the Arctic to infinity.
function miller(lon, lat) {
  return [lon, 1.25 * Math.asinh(Math.tan(0.8 * lat))]
}
miller.invert = (x, y) => [x, 1.25 * Math.atan(Math.sinh(0.8 * y))]
const projection = geoProjection(miller)
  .scale(1 / (2 * Math.PI))
  .translate([0, 0])
  .rotate([-11, 0])
  .precision(0.0003)
  .clipExtent([
    [-0.5, -0.36],
    [0.5, 0.2],
  ])
function shape(geo) {
  const result = new Path2D()
  geoPath(projection, result)(geo)
  return result
}
const coast = shape(land)
const boundaries = shape(borders)
const origin = [0, -0.075]
export function initMap(select, selectCountry, expandAtlas) {
  const scene = $('#scene'),
    canvas = $('#controls'),
    ctx = canvas.getContext('2d')
  const pins = $('#pins'),
    buttons = new Map(),
    pointers = new Map()
  const events = new AbortController()
  const { signal } = events
  let w,
    h,
    base,
    ratio,
    cities = [],
    labels = [],
    hits = []
  let cx = origin[0],
    cy = origin[1],
    zoom = 1
  let frame = 0,
    paused = false,
    start,
    moved,
    focus
  function resize() {
    if (paused) return
    w = scene.clientWidth
    h = scene.clientHeight
    if (!w || !h) return
    base = Math.min(w * 0.97, h * 1.44)
    ratio = Math.min(devicePixelRatio, 3, Math.sqrt(2000000 / (w * h)))
    draw()
  }
  function schedule() {
    if (!paused && !frame) frame = requestAnimationFrame(draw)
  }
  function draw() {
    if (frame) cancelAnimationFrame(frame)
    frame = 0
    if (paused || !base) return
    const size = base * zoom
    const [fill, stroke] = palettes[document.body.dataset.style] || palettes[1]
    // Restore native detail on release. Labels stay at native resolution throughout.
    const scale = moved && pointers.size ? Math.min(1.5, ratio) : ratio
    const width = Math.round(w * scale),
      height = Math.round(h * scale)
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width
      canvas.height = height
    }
    ctx.setTransform(scale, 0, 0, scale, 0, 0)
    ctx.clearRect(0, 0, w, h)
    ctx.save()
    ctx.beginPath()
    ctx.rect((w - size) / 2, 0, size, h)
    ctx.clip()
    ctx.translate(w / 2 - cx * size, h / 2 - cy * size)
    ctx.scale(size, size)
    ctx.lineJoin = 'round'
    for (let i = -1; i <= 1; i++) {
      if (Math.abs(cx - i) > 0.5 + w / (2 * size)) continue
      ctx.save()
      ctx.translate(i, 0)
      ctx.fillStyle = fill
      ctx.fill(coast)
      ctx.strokeStyle = stroke
      ctx.lineWidth = 0.6 / size
      ctx.stroke(coast)
      ctx.lineWidth = 0.65 / size
      ctx.strokeStyle = '#f9f8f2b0'
      ctx.stroke(boundaries)
      if (focus) {
        ctx.fillStyle = '#ff002539'
        ctx.strokeStyle = '#ff0025'
        ctx.lineWidth = 1 / size
        ctx.fill(focus)
        ctx.stroke(focus)
      }
      ctx.restore()
    }
    ctx.restore()
    drawPins(size)
  }
  function drawPins(size) {
    const active = new Set()
    hits = []
    const compact = zoom < 1.28
    const limit = compact ? 6 : Math.min(9, Math.ceil((w * h) / 24500))
    for (const { city, point, main } of labels) {
      if (compact && !main) continue
      const x = w / 2 + wrap(point[0] - cx) * size,
        y = h / 2 + (point[1] - cy) * size
      const half = Math.max(22, city.name.length * 7.75 + 5)
      if (x < half + 2 || x > w - half - 2 || y < 6 || y > h - 6) continue
      const side = y < h / 2 ? -1 : 1
      const offset = compact ? Math.min(0.373 * size, h * 0.393) : 0
      const py = compact ? h / 2 + side * offset : y + (y < 48 ? 30 : -30)
      if (py < 22 || py > h - 22 || (compact && Math.abs(y - h / 2) > offset - 28)) continue
      const top = Math.min(y - 8, py - 22),
        bottom = Math.max(y + 8, py + 22)
      if (
        hits.some(
          (b) => Math.abs(b.x - x) < b.half + half + 6 && top < b.bottom + 4 && bottom + 4 > b.top,
        )
      )
        continue
      hits.push({ x, y, top, bottom, half, city })
      ctx.beginPath()
      ctx.moveTo(x, y)
      ctx.lineTo(x, py - Math.sign(py - y) * 12)
      ctx.lineWidth = 0.75
      ctx.strokeStyle = '#15181c99'
      ctx.stroke()
      ctx.beginPath()
      ctx.arc(x, y, 3.4, 0, 2 * Math.PI)
      ctx.fillStyle = '#202529'
      ctx.fill()
      ctx.lineWidth = 1.4
      ctx.strokeStyle = '#fdfdfb'
      ctx.stroke()
      if (!buttons.has(city)) {
        const button = document.createElement('button')
        button.className = 'pin'
        const label = document.createElement('span')
        label.textContent = city.name
        button.append(label)
        button.onclick = (event) => {
          if (!event.detail) select(city) // Keyboard or assistive activation.
        }
        buttons.set(city, button)
        pins.append(button)
      }
      const button = buttons.get(city)
      button.style.transform = 'translate3d(' + x + 'px,' + py + 'px,0) translate(-50%,-50%)'
      active.add(city)
      if (active.size >= limit) break
    }
    for (const [city, button] of buttons)
      if (!active.has(city)) {
        button.remove()
        buttons.delete(city)
      }
  }
  function setView(x, y, z) {
    cx = wrap(x)
    const reach = Math.max(0, (z - 1) * 0.28)
    cy = clamp(y, Math.max(origin[1] - reach, -0.3), Math.min(origin[1] + reach, 0.17))
    if (zoom < 1.28 && z >= 1.28) expandAtlas()
    zoom = z
    focus = null
    schedule()
  }
  function reset() {
    setView(...origin, 1)
  }
  function pan(from, to, factor = 1) {
    const z = clamp(zoom * factor, 1, 10)
    const x = cx + ((from.x - w / 2) / zoom - (to.x - w / 2) / z) / base
    const y = cy + ((from.y - h / 2) / zoom - (to.y - h / 2) / z) / base
    setView(x, y, z)
  }
  function magnify(factor, at = { x: w / 2, y: h / 2 }) {
    pan(at, at, factor)
  }
  function position(e) {
    const rect = scene.getBoundingClientRect()
    return { x: e.clientX - rect.left, y: e.clientY - rect.top }
  }
  async function pick({ x, y }) {
    const point = [wrap(cx + (x - w / 2) / (base * zoom)), cy + (y - h / 2) / (base * zoom)]
    if (Math.abs(x - w / 2) > (base * zoom) / 2 || point[1] < -0.36 || point[1] > 0.2) return
    const location = projection.invert(point)
    const country = countries.find((country) => geoContains(country, location))
    focus = country && shape(country)
    schedule()
    const gesture = start
    await expandAtlas()
    if (start !== gesture || paused) return
    const rows = candidates(cities, country?.properties.code, location, zoom)
    if (rows.length === 1) select(rows[0])
    else if (rows.length) selectCountry(rows)
  }
  const dragged = (point) => Math.hypot(start.x - point.x, start.y - point.y) >= (start.city ? 8 : 5)
  scene.addEventListener(
    'pointerdown',
    (e) => {
      if (e.button !== 0) return
      const point = position(e)
      pointers.set(e.pointerId, point)
      const label = e.target.closest('.pin')
      // Labels live in the DOM, while their dots are drawn on the canvas.
      const pin = hits.find((p) =>
        label ? buttons.get(p.city) === label : Math.hypot(point.x - p.x, point.y - p.y) < 12,
      )
      start = { ...point, city: pin?.city }
      moved = pointers.size > 1
      canvas.setPointerCapture(e.pointerId)
    },
    { signal },
  )
  scene.addEventListener(
    'pointermove',
    (e) => {
      const prev = pointers.get(e.pointerId)
      if (!prev) return
      const point = position(e)
      if (!moved && !dragged(point)) return
      moved = true
      pointers.set(e.pointerId, point)
      const other = [...pointers.values()].find((p) => p !== point)
      if (!other) return pan(prev, point)
      const gap = (p) => Math.max(12, Math.hypot(other.x - p.x, other.y - p.y))
      const midpoint = (p) => ({ x: (p.x + other.x) / 2, y: (p.y + other.y) / 2 })
      pan(midpoint(prev), midpoint(point), gap(point) / gap(prev))
    },
    { signal },
  )
  function release(e) {
    const tracked = pointers.delete(e.pointerId)
    if (tracked && moved && !pointers.size) schedule()
    return tracked
  }
  scene.addEventListener('pointercancel', release, { signal })
  scene.addEventListener(
    'pointerup',
    (e) => {
      if (!release(e) || moved) return
      const point = position(e)
      if (dragged(point)) return
      if (start.city) select(start.city)
      else pick(point)
    },
    { signal },
  )
  scene.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault()
      magnify(Math.exp(-clamp(e.deltaY, -120, 120) * 0.002), position(e))
    },
    { signal, passive: false },
  )
  canvas.addEventListener(
    'keydown',
    (e) => {
      const delta = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[
        e.key
      ]
      if (delta) setView(cx + (delta[0] * 0.08) / zoom, cy + (delta[1] * 0.08) / zoom, zoom)
    },
    { signal },
  )
  $('.reset').onclick = $('.brand').onclick = reset
  $('.zoom button').onclick = () => magnify(1.5)
  $('.zoom button:last-child').onclick = () => magnify(1 / 1.5)
  addEventListener('roamstyle', schedule, { signal })
  const observer = new ResizeObserver(resize)
  observer.observe(scene)
  return {
    setCities(list) {
      cities = list
      labels = rankCities(list).map((city) => ({
        city,
        point: projection([city.lon, city.lat]),
        main: overview.includes(city.name),
      }))
      schedule()
    },
    pause() {
      paused = true
      pointers.clear()
      cancelAnimationFrame(frame)
      frame = 0
      canvas.width = canvas.height = 1
      focus = null
    },
    resume() {
      paused = false
      resize()
    },
    dispose() {
      this.pause()
      observer.disconnect()
      events.abort()
    },
  }
}
