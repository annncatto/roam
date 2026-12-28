// Vector tiles are drawing data, not navigation data. Join shared vertices only,
// so crossing lines (e.g. a flyover) don't silently become an intersection.
const WALK = 1,
  CAR = 2,
  SIZE = 4096
const rad = Math.PI / 180
const distance = (a, b) => Math.hypot(b.x - a.x, b.y - a.y)
const interpolate = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t })
const denied = (value) => ['no', 'private', 'restricted'].includes(value)

function access(p) {
  if (denied(p.access) || p.indoor || p.construction) return 0
  const street = [
    'primary',
    'secondary',
    'tertiary',
    'minor',
    'service',
    'residential',
    'unclassified',
    'living_street',
  ].includes(p.class)
  const footway = [
    'footway',
    'steps',
    'pedestrian',
    'bridleway',
    'cycleway',
    'path',
    'sidewalk',
  ].includes(p.subclass)
  let mask = 0
  if (
    !denied(p.foot) &&
    (street || ['path', 'track', 'pier', 'footway', 'pedestrian', 'steps'].includes(p.class)) &&
    (p.subclass !== 'cycleway' || ['yes', 'designated', 'permissive'].includes(p.foot))
  )
    mask |= WALK
  if (
    !footway &&
    !denied(p.motor_vehicle) &&
    !denied(p.motorcar) &&
    !denied(p.vehicle) &&
    (street || ['motorway', 'trunk'].includes(p.class))
  )
    mask |= CAR
  return mask
}

const decoded = new WeakMap()
function roads(tile) {
  if (decoded.has(tile)) return decoded.get(tile)
  const layer = tile.layers.transportation,
    result = []
  for (let i = 0; i < (layer?.length || 0); i++) {
    const f = layer.feature(i)
    if (f.type !== 2) continue
    const p = f.properties,
      mask = access(p)
    if (!mask) continue
    const direction = p.oneway === 'yes' || p.oneway === true ? 1 : Number(p.oneway)
    const forward = direction === -1 ? mask & WALK : mask
    const backward = direction === 1 ? mask & WALK : mask
    for (const line of f.loadGeometry())
      result.push({ line, forward, backward, factor: SIZE / (f.extent || layer.extent || SIZE) })
  }
  decoded.set(tile, result)
  return result
}

// Clip buffered lines to tile edges. Corresponding clips meet at the same
// rounded global coordinate even when the original vertices are off-tile.
function clip(a, b, left, top) {
  let lo = 0,
    hi = 1
  for (const [v, delta, start] of [
    [a.x, b.x - a.x, left],
    [a.y, b.y - a.y, top],
  ]) {
    if (!delta) {
      if (v < start || v > start + SIZE) return null
      continue
    }
    const t1 = (start - v) / delta,
      t2 = (start + SIZE - v) / delta
    lo = Math.max(lo, Math.min(t1, t2))
    hi = Math.min(hi, Math.max(t1, t2))
    if (lo >= hi) return null
  }
  return [lo ? interpolate(a, b, lo) : a, hi < 1 ? interpolate(a, b, hi) : b]
}

let cached
function graph(tiles) {
  if (
    cached &&
    cached.tiles.length === tiles.length &&
    tiles.every(
      (t, i) =>
        t.tile === cached.tiles[i].tile &&
        t.x === cached.tiles[i].x &&
        t.y === cached.tiles[i].y &&
        t.z === cached.tiles[i].z,
    )
  )
    return cached
  const vertices = new Map(),
    edges = []
  function node(p) {
    const x = Math.round(p.x),
      y = Math.round(p.y),
      id = x + ',' + y
    if (!vertices.has(id)) vertices.set(id, { x, y, links: [] })
    return vertices.get(id)
  }
  for (const { tile, x, y } of tiles) {
    const left = x * SIZE,
      top = y * SIZE
    for (const { line, forward, backward, factor } of roads(tile)) {
      let previous
      for (const point of line) {
        const next = { x: left + point.x * factor, y: top + point.y * factor }
        const part = previous && clip(previous, next, left, top)
        previous = next
        if (!part) continue
        const a = node(part[0]),
          b = node(part[1])
        if (a === b) continue
        const edge = { a, b, forward, backward, length: distance(a, b) }
        edges.push(edge)
        a.links.push(edge)
        b.links.push(edge)
      }
    }
  }
  return (cached = { tiles: tiles.slice(), edges, paths: new Map() })
}

// A nearby station platform or driveway may be isolated from the rest of
// the visible streets. Keep one projection per connected component in range.
function component(start, mode) {
  if (start[mode]) return start[mode]
  const stack = [start]
  start[mode] = start
  while (stack.length) {
    const v = stack.pop()
    for (const edge of v.links) {
      if (!((edge.forward | edge.backward) & mode)) continue
      const next = edge.a === v ? edge.b : edge.a
      if (next[mode]) continue
      next[mode] = start
      stack.push(next)
    }
  }
  return start
}

function snap(edges, p, mode, limit) {
  const best = new Map()
  for (const edge of edges) {
    const { a, b, forward, backward, length } = edge
    if (!((forward | backward) & mode)) continue
    if (
      p.x < Math.min(a.x, b.x) - limit ||
      p.x > Math.max(a.x, b.x) + limit ||
      p.y < Math.min(a.y, b.y) - limit ||
      p.y > Math.max(a.y, b.y) + limit
    )
      continue
    const dot = (p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)
    const t = Math.max(0, Math.min(1, dot / (length * length)))
    const point = interpolate(a, b, t),
      d = distance(point, p)
    if (d > limit) continue
    const id = component(a, mode)
    if (d < (best.get(id)?.d ?? Infinity)) best.set(id, { point, edge, t, d })
  }
  return best
}

// A* in projected tile coordinates. A snapped point can lie mid-block,
// including on a one-way street, so both partial edges obey direction.
function search(start, end, mode) {
  if (start.edge === end.edge && (start.t <= end.t ? start.edge.forward : start.edge.backward) & mode)
    return [start.point, end.point]
  const queue = [],
    best = new Map()
  function push(node, cost, previous) {
    if (cost >= (best.get(node) ?? Infinity)) return
    best.set(node, cost)
    const priority = cost + distance(node, end.point)
    let i = queue.length
    while (i && queue[i - 1].priority < priority) i--
    queue.splice(i, 0, { node, cost, priority, previous })
  }
  const first = start.edge,
    last = end.edge
  if (first.backward & mode || start.t === 0) push(first.a, start.t * first.length)
  if (first.forward & mode || start.t === 1) push(first.b, (1 - start.t) * first.length)
  while (queue.length) {
    const current = queue.pop(),
      { node, cost } = current
    if (cost !== best.get(node)) continue
    if (
      (node === last.a && (last.forward & mode || end.t === 0)) ||
      (node === last.b && (last.backward & mode || end.t === 1))
    ) {
      const path = [end.point]
      for (let v = current; v; v = v.previous) path.push(v.node)
      path.push(start.point)
      return path.reverse()
    }
    for (const edge of node.links) {
      const forward = edge.a === node
      if ((forward ? edge.forward : edge.backward) & mode)
        push(forward ? edge.b : edge.a, cost + edge.length, current)
    }
  }
  return null
}

export function streetPath(tiles, a, b, mode) {
  if (!tiles?.length || !['walk', 'car'].includes(mode)) return null
  const z = Math.max(...tiles.map((t) => t.z))
  if (z < 11) return null
  const { edges, paths } = graph(tiles.filter((t) => t.z === z))
  const key = [mode, a.lat, a.lon, b.lat, b.lon].join(',')
  if (paths.has(key)) return paths.get(key)
  const world = SIZE * 2 ** z
  const project = (p) => ({
    x: (world * (p.lon + 180)) / 360,
    y: (world * (1 - Math.asinh(Math.tan(p.lat * rad)) / Math.PI)) / 2,
  })
  const unproject = (p) => [
    Math.atan(Math.sinh(Math.PI * (1 - (2 * p.y) / world))) / rad,
    (p.x / world) * 360 - 180,
  ]
  const mask = mode === 'walk' ? WALK : CAR
  const locate = (p) =>
    snap(edges, project(p), mask, (250 * world) / (40075016.69 * Math.cos(p.lat * rad)))
  const starts = locate(a),
    ends = locate(b)
  let path = null,
    gap = Infinity
  for (const [id, start] of starts) {
    const end = ends.get(id)
    if (!end || start.d + end.d >= gap) continue
    const candidate = search(start, end, mask)
    if (candidate) {
      path = candidate
      gap = start.d + end.d
    }
  }
  let result = null
  if (path) {
    const points = [project(a), ...path, project(b)]
    const middle = points
      .slice(1, -1)
      .filter((p, i) => distance(p, points[i]) > 0.01 && distance(p, points.at(-1)) > 0.01)
    result = [[a.lat, a.lon], ...middle.map(unproject), [b.lat, b.lon]]
  }
  if (paths.size > 128) paths.clear()
  paths.set(key, result)
  return result
}
