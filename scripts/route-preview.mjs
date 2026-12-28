import { routeShape } from '../src/route-shape.js'

// Quantize to thumbnail pixels at publish time. The globe never downloads
// the full archive or decodes individual travel journals to draw this strip.
export function routePreview({ number, author }, trip) {
  const { x, y, paths, stops } = routeShape(trip, 80, 48, 5, 5)
  const pixel = (p) => [Math.round(x(p)), Math.round(y(p))]
  const dots = []
  for (const stop of stops) {
    const [u, v] = pixel(stop)
    if (!dots.some(([a, b]) => (u - a) ** 2 + (v - b) ** 2 < 25)) dots.push([u, v])
    if (dots.length === 16) break
  }
  let path = ''
  const stride = Math.ceil(paths.reduce((n, line) => n + line.length, 0) / 96)
  let index = 0
  for (const line of paths) {
    let previous
    for (const p of line) {
      if (index++ % stride) continue
      const point = pixel(p).join(' ')
      if (point === previous) continue
      path += (previous ? 'L' : 'M') + point
      previous = point
    }
  }
  return {
    number,
    author,
    city: trip.city.name,
    start: trip.start,
    days: trip.days.length,
    stops: trip.days.reduce((sum, day) => sum + day.length, 0),
    path,
    dots,
  }
}
