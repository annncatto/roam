// NOAA fractional-year approximation. Using UTC and east-positive longitude
// keeps the physical horizon independent of device time zone and DST.
// https://gml.noaa.gov/grad/solcalc/solareqns.PDF
const { sin, cos, asin, PI } = Math
const rad = PI / 180
const day = 86400000
const clamp = (n) => Math.max(0, Math.min(1, n))
function orbit({ lat, lon }, now) {
  const year = new Date(now).getUTCFullYear()
  const start = Date.UTC(year, 0)
  const a = (2 * PI * (now - start - day / 2)) / (Date.UTC(year + 1, 0) - start)
  const adjustment =
    229.18 *
    (0.000075 + 0.001868 * cos(a) - 0.032077 * sin(a) - 0.014615 * cos(2 * a) - 0.040849 * sin(2 * a))
  const declination =
    0.006918 -
    0.399912 * cos(a) +
    0.070257 * sin(a) -
    0.006758 * cos(2 * a) +
    0.000907 * sin(2 * a) -
    0.002697 * cos(3 * a) +
    0.00148 * sin(3 * a)
  const angle = (((now % day) / day) * 360 + adjustment / 4 + lon - 180) * rad
  const offset = sin(lat * rad) * sin(declination)
  const swing = cos(lat * rad) * cos(declination)
  const arc = (level) => Math.acos(Math.max(-1, Math.min(1, (level - offset) / Math.max(1e-8, swing))))
  return { offset, swing, angle, halfDay: arc(0), twilightAngle: arc(-sin(12 * rad)) }
}

function project({ offset, swing, halfDay }, angle) {
  const height = offset + swing * cos(angle)
  const altitude = asin(Math.min(1, Math.max(-1, height))) / rad

  // Project the visible day onto the print. At low winter sun the skyline
  // still gets a readable arc. Near the poles, keep midnight continuous.
  const hour = Math.atan2(sin(angle), cos(angle))
  const across = clamp(0.5 + hour / (2 * Math.max(0.15, halfDay)))
  const polar = clamp(1 + (offset - swing) / 0.1)
  const phase = across + polar * (0.5 + 0.5 * sin(angle) - across)
  const rise = clamp(height / Math.max(0.22, offset + swing))
  const light = clamp((altitude + 9) / 17)
  return {
    altitude,
    phase,
    rise,
    sink: clamp(-altitude / 5),
    twilight: clamp((altitude + 8) / 8) * clamp(1 - altitude / 15),
    daylight: light * light * (3 - 2 * light),
    sun: clamp((altitude + 5) / 3),
    night: clamp((-altitude - 6) / 6),
  }
}

export function sunlight(city, now = Date.now()) {
  const sun = orbit(city, now)
  return project(sun, sun.angle)
}

// Spend more of the short preview near the horizon. Polar days and nights
// follow the same orbit, without manufacturing a sunrise or sunset.
export function solarPreview(city, now = Date.now()) {
  const sun = orbit(city, now)
  return (progress) => project(sun, -sun.twilightAngle * cos(PI * progress))
}
