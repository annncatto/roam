import { valid, decodePolyline } from './polyline.js'
import { geoDistance } from 'd3-geo'

const scale = 1e6
const maxPoints = 3000
const maxLength = 12000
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
  const path = decodePolyline(encoded, scale, maxPoints)
  if (!path) return null
  const near = ([lat, lon], p) => geoDistance([lon, lat], [p.lon, p.lat]) * 6371008.8 <= 2
  if (path.length < 2 || !near(path[0], a) || !near(path.at(-1), b)) return null
  // Restore the original precision at the two markers.
  path[0] = [a.lat, a.lon]
  path[path.length - 1] = [b.lat, b.lon]
  return path
}
