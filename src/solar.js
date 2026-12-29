// NOAA fractional-year approximation. Using UTC and east-positive longitude
// keeps the physical horizon independent of device time zone and DST.
// https://gml.noaa.gov/grad/solcalc/solareqns.PDF
const { sin, cos, asin, PI } = Math
const rad = PI / 180
const day = 86400000
const clamp = (n) => Math.max(0, Math.min(1, n))
export function sunlight({ lat, lon }, now = Date.now()) {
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
  const height = sin(lat * rad) * sin(declination) + cos(lat * rad) * cos(declination) * cos(angle)
  const altitude = asin(Math.min(1, Math.max(-1, height))) / rad
  // The printed skyline takes up the lower part of the illustration.
  const light = clamp((altitude + 9) / 17)
  return {
    altitude,
    x: 54 + 11 * sin(angle),
    y: 59 - 28 * Math.sqrt(clamp(height)) + 23 * clamp(-altitude / 6),
    daylight: light * light * (3 - 2 * light),
    sun: clamp((altitude + 6) / 6),
    night: clamp((-altitude - 6) / 6),
  }
}
