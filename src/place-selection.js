// The same attraction may arrive from a different search provider. Match
// equivalent names only very near one another, so chains keep distinct branches.
const key = (p) => p.name.trim().normalize('NFKC').toLowerCase()
const nearby = (a, b) => Math.abs(a.lat - b.lat) + Math.abs(a.lon - b.lon) < 0.001
const same = (a, b) => a.id === b.id || (nearby(a, b) && key(a) === key(b))

export function placeSelection(trip) {
  const byId = new Map(),
    byName = new Map()
  const items = [],
    previous = []
  trip.days.forEach((day, index) => {
    for (const p of day) {
      const name = key(p)
      if (!byId.has(p.id)) {
        if (p.kind === 'spot' && !p.anchor) previous.push(p)
        byId.set(p.id, new Set())
      }
      if (!byName.has(name)) byName.set(name, [])
      byId.get(p.id).add(index)
      byName.get(name).push({ p, index })
    }
  })
  function days(p) {
    const dates = new Set(byId.get(p.id))
    for (const item of byName.get(key(p)) || []) if (nearby(p, item.p)) dates.add(item.index)
    return Array.from(dates).sort((a, b) => a - b)
  }
  // Keep a manual pin or a previous online result discoverable even offline.
  function withPrevious(found, query) {
    const rows = found.slice(0, 80)
    for (const p of previous) {
      if (rows.length >= 80) break
      if (query && !key(p).includes(query)) continue
      if (!rows.some((q) => same(p, q))) rows.push(p)
    }
    return rows
  }
  const indexOf = (p) => items.findIndex((q) => same(q, p))
  function toggle(p) {
    if (days(p).includes(trip.day)) return false
    const index = indexOf(p)
    if (index < 0) items.push(p)
    else items.splice(index, 1)
    return true
  }
  return { items, days, indexOf, toggle, withPrevious }
}

// Keep the final hotel or departure at the end. Do not copy mutable state
// from another day into a new stop.
export function insertPlaces(route, places) {
  const at = route.length - Number(route.at(-1)?.anchor === 'end')
  const additions = []
  for (const p of places) {
    if (route.some((q) => same(q, p)) || additions.some((q) => same(q, p))) continue
    const { name, id, lat, lon, kind, detail } = p
    additions.push({ id, name, lat, lon, kind, detail })
  }
  if (!additions.length) return -1
  route.splice(at, 0, ...additions)
  return at + additions.length - 1
}
