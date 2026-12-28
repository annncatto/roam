import { estimate } from './transit.js'
const DAY = 86400000
export const advance = (date, n) => new Date(Date.parse(date) + n * DAY).toISOString().slice(0, 10)
export const count = ({ start, end }) =>
  Math.max(1, Math.round((Date.parse(end) - Date.parse(start)) / DAY) + 1)
export const short = (date) => date.slice(5).replace('-', '.')
export function initial() {
  const now = new Date(),
    start = new Date(+now - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
  return { start, end: advance(start, 2), arrival: null, departure: null, hotels: [] }
}
export function build(city, draft, previous) {
  const { start, end } = draft
  const arrival = draft.arrival ? { ...draft.arrival } : null
  const departure = draft.departure ? { ...draft.departure } : null
  const n = count(draft),
    hotels = draft.hotels.slice(0, Math.max(1, n - 1))
  const days = Array.from({ length: n }, (_, i) => {
    const old = previous?.days[i] || []
    const defaults = {
      start: i ? hotels[i - 1] : arrival,
      hotel: n === 1 ? hotels[0] : null,
      end: i < n - 1 ? hotels[i] : departure,
    }
    // Keep custom order and journal entries, even after moving a reservation.
    const stops = []
    for (const stop of old) {
      if (!stop.anchor) {
        stops.push(stop)
        continue
      }
      const current = defaults[stop.anchor]
      if (current && current.id === stop.id) {
        // Keep notes, visits and leg choices, including when a time is cleared.
        const updated = { ...stop }
        for (const key of ['time', 'remind']) {
          if (current[key] != null) updated[key] = current[key]
          else delete updated[key]
        }
        stops.push(updated)
        delete defaults[stop.anchor]
      } else if (stop.visited || stop.note) stops.push({ ...stop, anchor: undefined })
    }
    if (defaults.start) stops.unshift({ ...defaults.start, anchor: 'start' })
    if (defaults.hotel)
      stops.splice(stops[0]?.anchor === 'start' ? 1 : 0, 0, { ...defaults.hotel, anchor: 'hotel' })
    if (defaults.end) stops.push({ ...defaults.end, anchor: 'end' })
    return stops
  })
  const extra =
    previous?.days
      .slice(n)
      .flat()
      .filter((p) => !p.anchor || p.visited || p.note)
      .map((p) => ({ ...p, anchor: undefined })) || []
  const last = days.at(-1)
  last.splice(last.length - (last.at(-1)?.anchor === 'end' ? 1 : 0), 0, ...extra)
  return {
    id: previous?.id || crypto.randomUUID(),
    ...(previous?.source && { source: previous.source }),
    ...(previous?.notified && { notified: { ...previous.notified } }),
    ...(previous?.tracks && {
      tracks: previous.tracks.map((t) => ({ ...t, day: Math.min(t.day, n - 1) })),
    }),
    city,
    start,
    end,
    arrival,
    departure,
    hotels,
    days,
    day: Math.min(previous?.day || 0, n - 1),
  }
}
export const modes = {
  walk: ['Footprints', '步行'],
  car: ['CarFront', '打车'],
  metro: ['TrainFront', '地铁'],
}
export function options(a, b, network) {
  return Object.keys(modes)
    .map((mode) => ({ mode, ...estimate(a, b, mode, network) }))
    .filter((x) => x.mode !== 'metro' || x.minutes > 0)
}
export function legs(route, network) {
  return route.slice(1).map((b, i) => {
    const a = route[i],
      opts = options(a, b, network)
    const [walk, car, metro] = opts
    return (
      opts.find((o) => o.mode === b.mode && b.from === a.id) ||
      (walk.minutes <= 20 ? walk : metro && metro.minutes <= car.minutes + 13 ? metro : car)
    )
  })
}

// Add unrounded distances so that changing the display precision never changes a trip total.
export function totals(segments) {
  let km = 0,
    minutes = 0
  for (const segment of segments) {
    km += segment.km
    minutes += segment.minutes
  }
  return { km, minutes }
}
