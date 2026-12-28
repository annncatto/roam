import { geoDistance } from 'd3-geo'

const scale = 1e6
const maxPoints = 3000
const maxLength = 12000
const valid = (lat, lon) =>
  Number.isFinite(lat) && Math.abs(lat) <= 90 && Number.isFinite(lon) && Math.abs(lon) <= 180

// Polyline6 stores signed deltas in microdegrees. Keep the complete leg or
// omit it so a truncated route can never be mistaken for a successful match.
export function encodePath(path) {
  if (!Array.isArray(path) || path.length < 2 || path.length > maxPoints) return ''
  let encoded = '',
    lat = 0,
    lon = 0
  function write(delta) {
    let value = delta < 0 ? -2 * delta - 1 : 2 * delta
    while (value >= 32) {
      encoded += String.fromCharCode(95 + (value & 31))
      value >>>= 5
    }
    encoded += String.fromCharCode(63 + value)
  }
  for (const point of path) {
    if (!Array.isArray(point) || point.length !== 2 || !valid(point[0], point[1])) return ''
    const x = Math.round(point[0] * scale),
      y = Math.round(point[1] * scale)
    write(x - lat)
    write(y - lon)
    if (encoded.length > maxLength) return ''
    lat = x
    lon = y
  }
  return encoded
}

export function decodePath(encoded, a, b) {
  if (
    typeof encoded !== 'string' ||
    encoded.length > maxLength ||
    !valid(a?.lat, a?.lon) ||
    !valid(b?.lat, b?.lon)
  )
    return null
  let i = 0,
    lat = 0,
    lon = 0
  function read() {
    let value = 0
    // Even a 360° delta fits in six 5-bit groups. Reject oversized,
    // noncanonical and truncated values before they can wrap around.
    for (let shift = 0; shift < 30 && i < encoded.length; shift += 5) {
      const group = encoded.charCodeAt(i++) - 63
      if (group < 0 || group > 63 || (shift && !group)) return NaN
      value |= (group & 31) << shift
      if (group < 32) return (value >>> 1) ^ -(value & 1)
    }
    return NaN
  }
  const path = []
  while (i < encoded.length) {
    if (path.length === maxPoints) return null
    lat += read()
    lon += read()
    if (!valid(lat / scale, lon / scale)) return null
    path.push([lat / scale, lon / scale])
  }
  const near = ([lat, lon], p) => geoDistance([lon, lat], [p.lon, p.lat]) * 6371008.8 <= 2
  if (path.length < 2 || !near(path[0], a) || !near(path.at(-1), b)) return null
  // Restore the original precision at the two markers.
  path[0] = [a.lat, a.lon]
  path[path.length - 1] = [b.lat, b.lon]
  return path
}
