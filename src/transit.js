// Station order follows OSM route memberships. Lines outside Qingdao are schematic.
const palette = ['#cf3157', '#008c80', '#4f69dc', '#e98d24', '#9c4dd5', '#0098cf', '#619a23']
const cell = (point) => [point.lat, point.lon]
const rad = Math.PI / 180
function greatCircleKm(lat1, lon1, lat2, lon2) {
  const h =
    Math.sin(((lat2 - lat1) * rad) / 2) ** 2 +
    Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(((lon2 - lon1) * rad) / 2) ** 2
  return 2 * 6371.0088 * Math.asin(Math.min(1, Math.sqrt(h)))
}
const km = (a, b) => greatCircleKm(a.lat, a.lon, b.lat, b.lon)

function pathKm(path) {
  let total = 0
  for (let i = 1; i < path.length; i++) {
    const [lat1, lon1] = path[i - 1],
      [lat2, lon2] = path[i]
    total += greatCircleKm(lat1, lon1, lat2, lon2)
  }
  return total
}
const minutes = (t) => (t < 10 ? Math.max(1, Math.round(t)) : Math.round(t / 5) * 5)

function packOSM({ elements, osm3s }, country) {
  const nodes = new Map(elements.filter((n) => n.type === 'node').map((n) => [n.id, n]))
  const routes = new Map(),
    stops = [],
    names = new Map()
  const stopIndex = (node) => {
    const tags = node.tags || {}
    const name = tags.name || tags['name:en'] || tags['name:zh']
    if (!name) return null
    const siblings = names.get(name) || []
    const other = siblings.find((i) => km(node, { lat: stops[i][1], lon: stops[i][2] }) < 0.5)
    if (other !== undefined) return other
    const index =
      stops.push([
        tags['name:zh-Hans'] || tags['name:zh'] || name,
        +node.lat.toFixed(5),
        +node.lon.toFixed(5),
      ]) - 1
    names.set(name, [...siblings, index])
    return index
  }
  for (const { type, tags, members } of elements) {
    if (
      type !== 'relation' ||
      !tags ||
      ['disused', 'construction', 'proposed'].some((k) => tags[k] && tags[k] !== 'no')
    )
      continue
    const id = (tags.ref || tags['name:zh'] || tags.name || '').split(/[：（(:→]/)[0].trim()
    if (!id || (country !== 'CN' && id.includes(';')) || id.length > 36) continue
    const sequence = members
      .filter((m) => m.type === 'node' && m.role?.startsWith('stop'))
      .map((m) => nodes.get(m.ref))
      .filter(Boolean)
      .map(stopIndex)
      .filter((s, i, all) => s !== null && s !== all[i - 1])
    if (sequence.length < 2) continue
    if (!routes.has(id)) {
      const name = country === 'CN' && /^\d+$/.test(id) ? id + '号线' : id
      const color = /^#[a-f0-9]{6}$/i.test(tags.colour)
        ? tags.colour
        : palette[routes.size % palette.length]
      routes.set(id, { id, name, color, sequences: [] })
    }
    routes.get(id).sequences.push(sequence)
  }
  // Retain branches, dropping reversed runs and express variants of the same line.
  for (const line of routes.values()) {
    const seen = new Set()
    line.sequences.sort((a, b) => b.length - a.length)
    line.sequences = line.sequences.filter((seq) => {
      if (seq.every((s) => seen.has(s))) return false
      seq.forEach((s) => seen.add(s))
      return true
    })
  }
  // Ignore isolated members of incomplete relations.
  const ordinals = new Map()
  for (const line of routes.values()) {
    line.sequences = line.sequences.map((seq) =>
      seq.map((s) => {
        if (!ordinals.has(s)) ordinals.set(s, ordinals.size)
        return ordinals.get(s)
      }),
    )
  }
  return {
    source: '© OpenStreetMap contributors, ODbL 1.0',
    timestamp: osm3s?.timestamp_osm_base,
    stops: [...ordinals.keys()].map((i) => stops[i]),
    lines: [...routes.values()],
  }
}

const networks = new WeakMap()

function network({ stops, lines, roads }) {
  const stations = stops.map(([name, lat, lon]) => ({ name, lat, lon, lines: [] }))
  const graph = stops.map(() => [])
  const geometry = lines.map(({ id, name, color, sequences, paths }) => {
    sequences.forEach((seq, index) => {
      const track = paths?.[index]
      let previous = 0
      for (const [i, s] of seq.entries()) {
        const station = stations[s]
        if (!station.lines.includes(id)) station.lines.push(id)
        // Match known station order to the nearest points along the original track.
        let end = previous,
          best = Infinity
        for (let j = previous; j < (track?.length || 0); j++) {
          const [lat, lon] = track[j]
          const dist = km(station, { lat, lon })
          if (dist < best) {
            best = dist
            end = j
          }
        }
        if (i > 0) {
          const from = seq[i - 1]
          const path = track?.slice(previous, end + 1)
          const distance = path?.length > 1 ? pathKm(path) : km(stations[from], station)
          // Average moving speed plus a stop allowance, in minutes.
          const time = distance * 1.45 + 0.65
          graph[from].push({ to: s, id, name, time, path })
          graph[s].push({ to: from, id, name, time, path: path?.slice().reverse() })
        }
        previous = end
      }
    })
    return { id, name, color, paths: paths || sequences.map((seq) => seq.map((s) => cell(stations[s]))) }
  })
  const metro = { lines: geometry, stations }
  networks.set(metro, { graph, roads })
  return metro
}

const snapshots = [
  ['qingdao', 36.07, 120.38],
  ['tokyo', 35.681, 139.761],
  ['shanghai', 31.23, 121.47],
  ['beijing', 39.91, 116.4],
  ['paris', 48.855, 2.353],
  ['kyoto', 35.01, 135.76],
  ['osaka', 34.67, 135.5],
  ['chengdu', 30.66, 104.07],
  ['hangzhou', 30.26, 120.16],
  ['guangzhou', 23.13, 113.27],
  ['shenzhen', 22.54, 114.05],
  ['chongqing', 29.56, 106.56],
  ['nanjing', 32.06, 118.79],
  ['xian', 34.26, 108.95],
  ['wuhan', 30.58, 114.29],
  ['hongkong', 22.3, 114.17],
  ['taipei', 25.04, 121.52],
  ['seoul', 37.56, 126.98],
  ['singapore', 1.29, 103.85],
  ['london', 51.511, -0.127],
  ['newyork', 40.75, -73.99],
  ['suzhou', 31.31, 120.62],
  ['changsha', 28.19, 112.98],
  ['xiamen', 24.48, 118.08],
  ['tianjin', 39.13, 117.2],
  ['harbin', 45.76, 126.63],
  ['dalian', 38.91, 121.62],
  ['jinan', 36.66, 117.04],
  ['sapporo', 43.06, 141.35],
  ['fukuoka', 33.594, 130.405],
  ['nagoya', 35.16, 136.91],
  ['bangkok', 13.75, 100.51],
  ['barcelona', 41.39, 2.17],
  ['rome', 41.9, 12.48],
  ['madrid', 40.4, -3.7],
  ['berlin', 52.51, 13.4],
  ['sydney', -33.87, 151.21],
  ['moscow', 55.75, 37.61],
  ['cairo', 30.05, 31.24],
  ['delhi', 28.62, 77.21],
  ['istanbul', 41.02, 28.97],
  ['vancouver', 49.28, -123.13],
  ['mexico', 19.43, -99.13],
  ['lima', -12.05, -77.05],
  ['honolulu', 21.31, -157.86],
  ['dubai', 25.2, 55.28],
  ['rio', -22.92, -43.2],
  ['la', 34.06, -118.25],
  ['buenosaires', -34.61, -58.39],
  ['sanfrancisco', 37.78, -122.42],
]
const cache = new Map()
async function load(city, file) {
  if (file) {
    try {
      const r = await fetch('./transit/' + file + '.json')
      if (r.ok) return network(await r.json())
    } catch {
      /* A missing snapshot can still be queried online. */
    }
  }
  const { lat, lon } = city
  const bounds = [lat - 0.14, lon - 0.18, lat + 0.14, lon + 0.18].map((v) => v.toFixed(3)).join(',')
  const q =
    '[out:json][timeout:15];rel["route"~"^(subway|monorail)$"](' +
    bounds +
    ')->.r;.r out body;(node(r.r:"stop");node(r.r:"stop_entry_only");node(r.r:"stop_exit_only"););out body;'
  const r = await fetch('https://overpass-api.de/api/interpreter?data=' + encodeURIComponent(q), {
    signal: AbortSignal.timeout(18000),
  })
  if (!r.ok) throw new Error('Transit data unavailable')
  return network(packOSM(await r.json(), city.code))
}

export async function getMetro(city) {
  const file = snapshots
    .map(([id, lat, lon]) => ({ id, distance: km({ lat, lon }, city) }))
    .filter((s) => s.distance < 16)
    .sort((a, b) => a.distance - b.distance)[0]?.id
  const key = file || [city.lat, city.lon].join(',')
  if (!cache.has(key)) {
    cache.set(
      key,
      load(city, file).catch(() => {
        cache.delete(key)
        return { lines: [], stations: [] }
      }),
    )
  }
  return cache.get(key)
}

function nearby(stations, p) {
  return stations
    .map((s, i) => ({ i, d: km(s, p) }))
    .filter((s) => s.d <= 1.8 && stations[s.i].lines.length)
    .sort((a, b) => a.d - b.d)
    .slice(0, 6)
}

// Multi-source Dijkstra over (station, line) includes walk access and transfers.
function ride(a, b, metro, graph) {
  const { stations } = metro
  const starts = nearby(stations, a),
    ends = nearby(stations, b)
  if (!starts.length || !ends.length || starts[0].i === ends[0].i) return null
  const exits = new Map(ends.map(({ i, d }) => [i, d * 16 + 2]))
  const queue = [],
    best = new Map()
  function visit(i, via, prev, time) {
    const key = i + '/' + (via?.id || '')
    if (time >= (best.get(key) ?? Infinity)) return
    best.set(key, time)
    const item = { key, i, via, prev, time }
    let index = queue.length
    while (index > 0 && queue[index - 1].time < time) index--
    queue.splice(index, 0, item)
  }
  for (const { i, d } of starts) visit(i, null, null, 5 + d * 16)
  let winner = null,
    total = Infinity
  while (queue.length) {
    const at = queue.pop()
    if (at.time >= total) break
    if (at.time !== best.get(at.key)) continue
    if (at.via && exits.has(at.i) && at.time + exits.get(at.i) < total) {
      total = at.time + exits.get(at.i)
      winner = at
    }
    for (const edge of graph[at.i]) {
      if (edge.to === at.prev?.i) continue
      const transfer = at.via && at.via.id !== edge.id ? 6 : 0
      visit(edge.to, edge, at, at.time + transfer + edge.time)
    }
  }
  if (!winner) return null
  const steps = []
  for (let state = winner; state; state = state.prev) steps.push(state)
  const path = [cell(a)],
    lineNames = []
  for (const { i, via } of steps.reverse()) {
    if (via && via.name !== lineNames.at(-1)) lineNames.push(via.name)
    if (via?.path?.length) path.push(...via.path)
    else path.push(cell(stations[i]))
  }
  path.push(cell(b))
  return { km: pathKm(path), minutes: minutes(total), label: lineNames.join(' → '), path }
}

function roadMinutes(distance, mode, duration) {
  // Estimate central-city driving at 26 km/h, longer stretches at 52 km/h.
  const driveTime = ((Math.min(distance, 12) + distance) * 60) / 52
  const time =
    mode === 'walk' ? duration || (distance * 60) / 4.6 : 5 + (duration ? duration * 1.25 : driveTime)
  return minutes(time)
}

export function streetEstimate(path, mode) {
  if (!Array.isArray(path) || path.length < 2 || (mode !== 'walk' && mode !== 'car')) return null
  const distance = pathKm(path)
  return { km: distance, minutes: distance < 0.01 ? 0 : roadMinutes(distance, mode), path }
}

export function estimate(a, b, mode, metro) {
  const direct = km(a, b)
  if (direct < 0.01) return { km: 0, minutes: 0, label: '', path: null }
  const { graph, roads } = networks.get(metro) || {}
  if (mode === 'metro') {
    return (graph && ride(a, b, metro, graph)) || { km: 0, minutes: 0, label: '暂无线路', path: null }
  }
  // Walking paths are reusable in both directions. Driving paths may use one-way streets.
  const road = roads?.[[mode, a.id, b.id].join(',')]
  const reverse = mode === 'walk' && !road && roads?.[[mode, b.id, a.id].join(',')]
  const [distance, duration, geometry] = road || reverse || []
  const path = geometry ? [cell(a), ...(reverse ? geometry.slice().reverse() : geometry), cell(b)] : null
  // Without a route, use the same detour factor for travel time and distance.
  const modeledKm = distance || direct * (mode === 'walk' ? 1.24 : 1.35)
  return {
    km: path ? pathKm(path) : modeledKm,
    minutes: roadMinutes(modeledKm, mode, duration),
    label: '',
    path,
  }
}
