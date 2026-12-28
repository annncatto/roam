export const valid = (lat, lon) =>
  Number.isFinite(lat) && Math.abs(lat) <= 90 && Number.isFinite(lon) && Math.abs(lon) <= 180

// Road legs and city boundaries share the delta encoding, with different precision.
export function decodePolyline(encoded, scale, maxPoints) {
  if (typeof encoded !== 'string') return null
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
  return path
}
