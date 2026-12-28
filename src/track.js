import { geoDistance } from 'd3-geo'

const distance = ([a, b], [c, d]) => 6371008.8 * geoDistance([b, a], [d, c])
const validTime = (t) => Number.isFinite(t) && t >= 0 && t <= 8.64e15
const validPosition = (lat, lon) =>
  Number.isFinite(lat) && Math.abs(lat) <= 90 && Number.isFinite(lon) && Math.abs(lon) <= 180
const coordinate = (n) => Math.round(n * 1e6) / 1e6
const array = (value) => (Array.isArray(value) ? value : [])
const maxGap = 90000
// Allow 70 m/s plus a small GPS measurement margin.
const implausible = (meters, elapsed) => meters > 0.07 * elapsed + 15

export function newTrack(day, now = Date.now()) {
  return { day, started: now, ended: null, segments: [], marks: [], meters: 0 }
}

export function lastFix(track) {
  return track?.segments?.at(-1)?.at(-1) ?? null
}

// A live update may replace the tail, never an earlier point. The ellipse
// through b with foci a and c bounds b's deviation from the straight line ac.
function extend(track, point, step) {
  const line = track.segments.at(-1)
  const a = line.at(-2)
  if (a && point[2] - a[2] <= 10000) {
    const ab = distance(a, line.at(-1))
    const ac = distance(a, point)
    if (ac > Math.max(ab, step) && (ab + step) ** 2 - ac ** 2 <= 4 * 2 ** 2) {
      line.pop()
      step = ac - ab
    }
  }
  line.push(point)
  track.meters += step
}

export function appendFix(track, position, breakSegment = false) {
  const { latitude: lat, longitude: lon, accuracy } = position?.coords ?? {}
  const ts = position?.timestamp
  if (
    track.ended !== null ||
    !validPosition(lat, lon) ||
    !validTime(ts) ||
    ts < track.started - 10000 ||
    !Number.isFinite(accuracy) ||
    accuracy < 0
  )
    return 'invalid'
  if (accuracy > 65) return 'inaccurate'
  // Browsers can return a recent cached position as the initial fix.
  const point = [coordinate(lat), coordinate(lon), Math.max(track.started, Math.round(ts))]
  const prev = lastFix(track)
  if (prev && point[2] <= prev[2]) return 'invalid'
  if (!prev || breakSegment) {
    track.segments.push([point])
    return 'accepted'
  }
  const elapsed = point[2] - prev[2]
  const step = distance(prev, point)
  if (step < Math.max(7, accuracy * 0.8)) return 'stationary'
  if (elapsed > maxGap) track.segments.push([point])
  else {
    if (implausible(step, elapsed)) return 'inaccurate'
    if (elapsed < 800) return 'stationary'
    extend(track, point, step)
  }
  return 'accepted'
}

// Rebuild backups from the known fields only. Do not start a location watch
// or trust a stored total. A manual marker is useful even without GPS access.
export function cleanTracks(raw, dayCount) {
  if (!Number.isInteger(dayCount) || dayCount < 1) return []
  const tracks = []
  for (const item of array(raw)) {
    if (!Number.isInteger(item?.day) || item.day < 0 || !validTime(item.started)) continue
    const track = newTrack(Math.min(item.day, dayCount - 1), item.started)
    for (const line of array(item.segments)) {
      let first = true
      for (const point of array(line)) {
        if (!Array.isArray(point)) continue
        const [lat, lon, at] = point
        const prev = lastFix(track)
        if (!validPosition(lat, lon) || !validTime(at) || at < track.started || (prev && at <= prev[2]))
          continue
        const fix = [lat, lon, at]
        if (first || at - prev[2] > maxGap) track.segments.push([fix])
        else {
          const step = distance(prev, fix)
          if (implausible(step, at - prev[2])) continue
          track.meters += step
          track.segments.at(-1).push(fix)
        }
        first = false
      }
    }
    track.ended = Math.max(validTime(item.ended) ? item.ended : 0, lastFix(track)?.[2] ?? track.started)
    for (const mark of array(item.marks)) {
      const { lat, lon, at, name, note } = mark ?? {}
      if (!validPosition(lat, lon) || !validTime(at) || at < track.started) continue
      track.marks.push({
        lat,
        lon,
        at,
        name: (typeof name === 'string' && name.trim().slice(0, 90)) || '标记',
        note: typeof note === 'string' ? note.slice(0, 2000) : '',
      })
      if (!validTime(item.ended)) track.ended = Math.max(track.ended, at)
    }
    if (track.segments.length || track.marks.length) tracks.push(track)
  }
  return tracks
}
