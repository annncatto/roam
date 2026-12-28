import { decodePath } from './leg-path.js'
import { cleanTracks } from './track.js'
import { validTime, leads } from './departure.js'

// Backups and public Issues are untrusted. Rebuild only fields the planner uses.
const text = (s, max = 160) => (typeof s === 'string' ? s.slice(0, max) : '')
function coordinates(p) {
  if (
    !text(p?.name).trim() ||
    !Number.isFinite(p.lat) ||
    !Number.isFinite(p.lon) ||
    Math.abs(p.lat) > 90 ||
    Math.abs(p.lon) > 180
  )
    throw Error()
  return { name: text(p.name), lat: p.lat, lon: p.lon }
}
function stop(p, i, list) {
  const item = {
    ...coordinates(p),
    id: text(p.id, 256) || (Number.isSafeInteger(p.id) ? String(p.id) : crypto.randomUUID()),
    kind: ['hotel', 'station'].includes(p.kind) ? p.kind : 'spot',
  }
  if (text(p.detail)) item.detail = text(p.detail, 500)
  if (text(p.note)) item.note = text(p.note, 4000)
  if (p.visited === true) item.visited = true
  if (['start', 'hotel', 'end'].includes(p.anchor)) item.anchor = p.anchor
  if (['walk', 'car', 'metro'].includes(p.mode) && text(p.from, 256)) {
    item.mode = p.mode
    item.from = text(p.from, 256)
    if (p.road === false) item.road = false
    if (p.road === true) {
      item.road = true
      const a = list?.[i - 1]
      if (
        a &&
        item.mode !== 'metro' &&
        String(a.id) === item.from &&
        p.roadPath &&
        decodePath(p.roadPath, a, item)
      )
        item.roadPath = p.roadPath
    }
  }
  if (validTime(p.time)) {
    item.time = p.time
    if (leads.includes(p.remind)) item.remind = p.remind
  }
  return item
}
function validDate(value) {
  return (
    typeof value === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 10) === value
  )
}
export function importTrip(raw, remote = false) {
  try {
    const { id, city, start, end, arrival, departure, hotels, day, days, tracks, source, notified } = raw
    if (!text(id) || !validDate(start) || !validDate(end)) return null
    const n = 1 + (Date.parse(end) - Date.parse(start)) / 86400000
    if (
      !Number.isInteger(city.zoom) ||
      city.zoom < 3 ||
      city.zoom > 19 ||
      !Number.isInteger(day) ||
      day < 0 ||
      day >= n ||
      n > 90 ||
      !Array.isArray(days) ||
      days.length !== n ||
      !Array.isArray(hotels) ||
      hotels.length > 90
    )
      return null
    if (!days.every((stops) => Array.isArray(stops) && (!remote || stops.length <= 300))) return null
    const trip = {
      id: text(id),
      city: {
        ...coordinates(city),
        zoom: city.zoom,
        en: text(city.en),
        country: text(city.country),
        code: text(city.code, 8),
      },
      start,
      end,
      day,
      arrival: arrival ? stop(arrival) : null,
      departure: departure ? stop(departure) : null,
      hotels: hotels.map((p) => (p ? stop(p) : null)),
      days: days.map((stops) => stops.map(stop)),
    }
    if (tracks) trip.tracks = cleanTracks(tracks, n)
    if (!remote && Number.isSafeInteger(source?.number) && source.number > 0 && text(source.author))
      trip.source = { number: source.number, author: text(source.author) }
    if (!remote && notified)
      trip.notified = { arrival: text(notified.arrival), departure: text(notified.departure) }
    return trip
  } catch {
    return null
  }
}
