import L from 'leaflet'
import { toast } from './ui'

let source
const credits =
  '<a href="https://openfreemap.org/">OpenFreeMap</a> · <a href="https://openmaptiles.org/">OpenMapTiles</a> · <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap</a>'

// Keep text sharp on phones without allocating several full 4K buffers on
// wide, high-DPI screens. Leaflet's tile size stays in CSS pixels throughout.
function pixelRatio(map) {
  const { x, y } = map.getSize()
  return Math.min(devicePixelRatio, 2, Math.max(1, Math.sqrt(2_500_000 / (x * y))))
}
function labels(map) {
  const layer = L.DomUtil.create('canvas', 'leaflet-zoom-hide place-labels', map.getPane('overlayPane'))
  layer.style.cssText = 'position:absolute;pointer-events:none;z-index:0'
  let pending = 0
  function redraw(tiles) {
    if (pending) return
    pending = requestAnimationFrame(() => {
      pending = 0
      const { x: w, y: h } = map.getSize(),
        ratio = pixelRatio(map)
      const width = Math.ceil(w * ratio),
        height = Math.ceil(h * ratio)
      if (layer.width !== width || layer.height !== height) {
        layer.width = width
        layer.height = height
      }
      layer.style.width = w + 'px'
      layer.style.height = h + 'px'
      L.DomUtil.setPosition(layer, map.containerPointToLayerPoint([0, 0]))
      const ctx = layer.getContext('2d')
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
      ctx.clearRect(0, 0, w, h)
      const origin = map.project(map.getCenter()).subtract([w / 2, h / 2])
      const names = [],
        taken = [],
        seen = new Set()
      for (const { el, current, coords } of Object.values(tiles)) {
        if (!current || !el.names) continue
        const scale = map.getZoomScale(map.getZoom(), coords.z)
        const left = coords.x * 512 * scale - origin.x
        const top = coords.y * 512 * scale - origin.y
        for (const n of el.names) {
          const x = left + n.x * scale,
            y = top + n.y * scale
          if (x >= 0 && x <= w && y >= 0 && y <= h) names.push({ ...n, x, y })
        }
      }
      ctx.textBaseline = 'middle'
      ctx.textAlign = 'center'
      ctx.lineJoin = 'round'
      const overview = map.getZoom() < 15
      for (const { x, y, name, weight, color, angle } of names.sort((a, b) => b.weight - a.weight)) {
        if (seen.has(name)) continue
        const size = weight >= 3 ? 12 : 11
        ctx.font = (weight >= 3 ? 500 : 400) + ' ' + size + 'px sans-serif'
        const sw = ctx.measureText(name).width / 2
        const dx = Math.abs(Math.cos(angle) * sw) + (overview ? 49 : 29),
          dy = Math.abs(Math.sin(angle) * sw) + (overview ? 37 : 23)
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
// Keep the display grid at the requested zoom. Scaling a z15 canvas to z19
// would create an 8192 CSS pixel tile before the pane's colour filter.
function vectorLayer(map, fallback) {
  const layer = L.gridLayer({
    tileSize: 512,
    zIndex: 2,
    maxZoom: 19,
    minZoom: 3,
    attribution: credits,
    keepBuffer: 0,
    updateWhenIdle: true,
    updateWhenZooming: false,
  })
  const names = labels(map)
  let moving = false
  const start = () => {
    moving = true
  }
  const update = () => {
    if (!moving) names.redraw(layer._tiles)
  }
  const finish = () => {
    moving = false
    for (const tile of sources.values()) tile.resume?.()
    pump()
    update()
  }
  const sources = new Map()
  // Keep a short history of compressed source data, never whole canvases.
  const recent = new Map()
  const previews = new Map()
  let cachedBytes = 0
  const queue = new Set()
  let tileId = 0,
    drawing,
    renderer
  try {
    renderer = new Worker(new URL('./basemap.worker.js', import.meta.url), { type: 'module' })
  } catch {
    names.remove()
    return null
  }
  renderer.onerror = renderer.onmessageerror = (event) => {
    event.preventDefault()
    fallback()
  }
  // Only one job crosses the worker boundary at a time. A pan or zoom can
  // discard all queued jobs immediately, even while decoding a dense tile.
  function pump() {
    if (drawing || !queue.size) return
    for (const job of queue) {
      if (moving && job.el.preview) continue
      drawing = job
      break
    }
    if (!drawing) return
    queue.delete(drawing)
    const { tile, coords, factor } = drawing
    renderer.postMessage({
      id: tile.data.id,
      bytes: tile.sent ? undefined : tile.data.bytes,
      size: Math.round(512 * pixelRatio(map)),
      factor,
      z: coords.z,
      dx: (coords.x % factor) * 512,
      dy: (coords.y % factor) * 512,
    })
    tile.sent = true
  }
  // Downsample each completed tile once, spreading the work over the
  // worker's replies instead of copying a whole viewport on the next wheel.
  function remember(bitmap, coords) {
    const key = layer._tileCoordsToKey(coords)
    if (previews.has(key)) return
    let thumb
    if (previews.size === 48) {
      const first = previews.keys().next().value
      thumb = previews.get(first)
      previews.delete(first)
    } else {
      thumb = document.createElement('canvas')
      thumb.width = thumb.height = 96
    }
    thumb.getContext('2d').drawImage(bitmap, 0, 0, 96, 96)
    previews.set(key, thumb)
  }
  renderer.onmessage = ({ data: { bitmap, names } }) => {
    const { el, done, tile } = drawing
    if (el.job) {
      remember(bitmap, drawing.coords)
      el.width = el.height = bitmap.width
      const ctx = el.getContext('bitmaprenderer')
      if (ctx) ctx.transferFromImageBitmap(bitmap)
      else el.getContext('2d').drawImage(bitmap, 0, 0)
      el.names = names
      el.roads = tile.data
      done(null, el)
      update()
    }
    bitmap.close()
    drawing = null
    pump()
  }

  // A single transient CDN error would otherwise replace the whole map
  // with raster tiles and take the local road graph with it.
  async function readVector(url, signal, metadata = false) {
    for (let retry = 0; ; retry++) {
      signal.throwIfAborted()
      let response
      try {
        response = await fetch(url, { signal })
        if (response.ok) return await (metadata ? response.json() : response.arrayBuffer())
      } catch (error) {
        if (retry || signal.aborted) throw error
      }
      if (retry || (response && response.status < 500)) throw Error('Vector source unavailable')
      await new Promise((resolve) => setTimeout(resolve, 220))
    }
  }
  source ??= readVector('https://tiles.openfreemap.org/planet', AbortSignal.timeout(7500), true).then(
    (x) => x.tiles[0],
  )

  function request(key, coords) {
    const controller = new AbortController()
    const tile = { key, controller, users: new Set(), data: { ...coords, id: ++tileId } }
    sources.set(key, tile)
    if (recent.has(key)) {
      tile.data = recent.get(key)
      recent.delete(key)
      cachedBytes -= tile.data.bytes.byteLength
      return tile
    }
    source
      .then(async (url) => {
        // Don't fetch intermediate levels covered by previews. The z14
        // source is shared by every display level from z15 onwards.
        if (!controller.signal.aborted && moving && [...tile.users].every(({ el }) => el.preview)) {
          await new Promise((resolve) => {
            tile.resume = resolve
          })
          tile.resume = null
        }
        if (controller.signal.aborted) throw controller.signal.reason
        return readVector(
          L.Util.template(url, coords),
          AbortSignal.any([controller.signal, AbortSignal.timeout(12000)]),
        )
      })
      .then((bytes) => {
        if (controller.signal.aborted) return
        tile.data.bytes = bytes
        for (const job of tile.users) queue.add(job)
        pump()
      })
      .catch(() => {
        if (!controller.signal.aborted) fallback()
      })
    return tile
  }
  layer.createTile = (coords, done) => {
    const el = document.createElement('canvas')
    const factor = 2 ** Math.max(0, coords.z - 15)
    const parent = {
      x: Math.floor(coords.x / factor),
      y: Math.floor(coords.y / factor),
      z: Math.min(14, coords.z - 1),
    }
    const key = [parent.z, parent.x, parent.y].join('/')
    const tile = sources.get(key) || request(key, parent)
    const job = (el.job = { el, done, tile, coords, factor })
    tile.users.add(job)
    if (tile.data.bytes) queue.add(job)
    return el
  }
  // Crop the visible parent into its new children while awaiting sharper
  // data. This bounds the compositor's scale even across a long wheel burst.
  layer.on('tileloadstart', ({ tile: el, coords: { x, y, z } }) => {
    for (let d = 0; d <= 7 && z - d >= 3; d++) {
      const factor = 2 ** d
      const left = Math.floor(x / factor),
        top = Math.floor(y / factor)
      const key = [left, top, z - d].join(':')
      const parent = layer._tiles[key]
      const wrappedKey = [Math.floor(el.job.coords.x / factor), top, z - d].join(':')
      const src = parent?.active ? parent.el : previews.get(wrappedKey)
      if (!src) continue
      const size = src.width / factor
      const width = Math.max(1, Math.round(size))
      el.width = el.height = width
      el.getContext('2d').drawImage(
        src,
        (x - left * factor) * size,
        (y - top * factor) * size,
        size,
        size,
        0,
        0,
        width,
        width,
      )
      el.preview = !parent?.active || z < 15
      el.style.visibility = 'visible'
      // Release the parent, but leave 'loaded' unset until real data arrives.
      layer._tiles[[x, y, z].join(':')].active = true
      break
    }
    pump()
  })
  layer.on('tileunload', ({ tile: el }) => {
    const job = el.job
    const tile = job.tile
    el.job = el.roads = el.names = null
    el.width = el.height = 0
    queue.delete(job)
    tile.users.delete(job)
    if (tile.users.size) return
    // Leaflet removes the previous grid before adding the new one. Let
    // this view reset finish before releasing a source required by both.
    queueMicrotask(() => {
      if (tile.users.size || sources.get(tile.key) !== tile) return
      sources.delete(tile.key)
      tile.controller.abort()
      tile.resume?.()
      if (tile.data.bytes) {
        recent.set(tile.key, tile.data)
        cachedBytes += tile.data.bytes.byteLength
        while (recent.size > 48 || cachedBytes > 6 * 1024 * 1024) {
          const key = recent.keys().next().value
          cachedBytes -= recent.get(key).bytes.byteLength
          recent.delete(key)
        }
      }
      if (tile.sent) renderer.postMessage({ id: tile.data.id, release: true })
    })
  })
  map.on('movestart', start)
  map.on('moveend', finish)
  layer.once('remove', () => {
    map.off('movestart', start)
    map.off('moveend', finish)
    recent.clear()
    previews.clear()
    names.remove()
    for (const tile of sources.values()) {
      tile.controller.abort()
      tile.resume?.()
    }
    sources.clear()
    queue.clear()
    renderer.terminate()
  })
  return layer
}

export function basemap(map, refresh) {
  let dead = false
  const fallback = () => {
    if (dead) return
    dead = true
    source = null
    if (layer) map.removeLayer(layer)
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      keepBuffer: 0,
      updateWhenIdle: true,
      className: 'raster-fallback',
      attribution: credits.split(' · ').pop(),
    })
      .addTo(map)
      .once('tileerror', () => toast('底图加载失败，请检查网络'))
  }
  const layer = typeof OffscreenCanvas !== 'undefined' && vectorLayer(map, fallback)
  if (!layer) {
    fallback()
    return () => null
  }
  // Keep successful matches for this map even if later tiles or the
  // routing worker fail. They are independent of the current graph.
  const recent = new Map()
  map.once('unload', () => {
    dead = true
    recent.clear()
  })
  layer.addTo(map)
  // One worker per open map. A redraw asks for all its legs synchronously,
  // so send them together and only include bytes for newly visible tiles.
  let worker,
    generation = 0,
    sourceZoom = 0,
    moving = false,
    busy = false,
    disabled = false
  let visible = [],
    bounds = [],
    sent = new Set(),
    jobs = []
  const paths = new Map()
  function syncTiles() {
    // Multiple display tiles share a single source. Reordering children after a
    // pan must not rebuild the graph or resend the same street data.
    const unique = new Set()
    for (const { current, el } of Object.values(layer._tiles))
      if (current && el.roads?.z >= 11) unique.add(el.roads)
    if (visible.length === unique.size && visible.every((t) => unique.has(t))) return
    visible = [...unique]
    // Match streetPath's graph resolution, not the display zoom. All
    // overzoomed views use the same z14 source streets.
    sourceZoom = visible.reduce((z, tile) => Math.max(z, tile.z), 0)
    generation++
    jobs = []
    paths.clear()
    if (worker && (busy || !visible.some((t) => sent.has(t.id)))) {
      // Drop a superseded graph and cancel any running search.
      worker.terminate()
      worker = null
      busy = false
      sent.clear()
    }
    bounds = visible.map(({ x, y, z }) =>
      L.latLngBounds(
        map.unproject([x * 256, y * 256], z),
        map.unproject([(x + 1) * 256, (y + 1) * 256], z),
      ),
    )
  }
  const startMove = () => {
    moving = true
  }
  const endMove = () => {
    moving = false
    if (!layer.isLoading()) syncTiles()
  }
  layer.on('load', () => {
    syncTiles()
    refresh()
  })
  map.on('movestart', startMove)
  map.on('moveend', endMove)
  function dispose() {
    disabled = true
    worker?.terminate()
    map.off('movestart', startMove)
    map.off('moveend', endMove)
    visible = []
    bounds = []
    jobs = []
    paths.clear()
    sent.clear()
  }
  layer.once('remove', dispose)

  function unavailable(event) {
    event?.preventDefault()
    if (event && event.target !== worker) return
    dispose()
    if (!dead && !moving) refresh()
  }

  function flush() {
    if (disabled || dead || busy || !jobs.length) return
    try {
      if (!worker) {
        worker = new Worker(new URL('./roads.worker.js', import.meta.url), { type: 'module' })
        worker.onerror = worker.onmessageerror = unavailable
        worker.onmessage = ({ data }) => {
          if (disabled || dead || data.generation !== generation) return
          busy = false
          let improved = false
          for (const [key, path] of data.results) {
            if (!path?.length || recent.get(key)?.z >= sourceZoom) continue
            paths.set(key, path)
            recent.delete(key)
            recent.set(key, { z: sourceZoom, path })
            improved = true
          }
          while (recent.size > 128) recent.delete(recent.keys().next().value)
          flush()
          if (improved && !moving && !layer.isLoading()) refresh()
        }
      }
      const message = { generation, jobs }
      if (visible.length !== sent.size || visible.some((t) => !sent.has(t.id))) {
        // Leaflet can reuse a buffered tile on the next pan. Leave its buffer intact.
        message.tiles = visible.map((t) => (sent.has(t.id) ? t.id : t))
        sent = new Set(visible.map((t) => t.id))
      }
      worker.postMessage(message)
      busy = true
      jobs = []
    } catch {
      unavailable()
    }
  }

  return (from, to, mode) => {
    if (mode === 'metro') return null
    const key = [mode, from.lat, from.lon, to.lat, to.lon].join(',')
    const match = recent.get(key)
    if (match) {
      // Refresh recency and keep the same geometry across pans and zoom-outs.
      recent.delete(key)
      recent.set(key, match)
      if (match.z >= sourceZoom) return match.path
    }
    const last = match?.path || null
    if (dead || disabled || moving || layer.isLoading() || !visible.length) return last
    if (paths.has(key)) return paths.get(key) || last
    paths.set(key, null)
    // Both endpoints need streets within the 250 m snap radius used by roads.js.
    for (const p of [from, to]) {
      const area = L.latLng(p.lat, p.lon).toBounds(500)
      if (!bounds.some((tile) => tile.intersects(area))) return last
    }
    if (!jobs.length) queueMicrotask(flush)
    jobs.push({ key, mode, a: { lat: from.lat, lon: from.lon }, b: { lat: to.lat, lon: to.lon } })
    return last
  }
}
