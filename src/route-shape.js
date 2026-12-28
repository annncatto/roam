// A local equirectangular projection keeps the itinerary to scale at city distances.
// Each day starts its own path, including trips that cross the antimeridian.
export function routeShape(trip, w, h, padX = 21, padY = 16) {
  const cos = Math.max(0.01, Math.cos((trip.city.lat * Math.PI) / 180))
  const project = ({ lat, lon, visited }) => ({
    x: (((lon - trip.city.lon + 540) % 360) - 180) * cos,
    y: trip.city.lat - lat,
    visited,
  })
  const days = trip.days.map((day) => day.map(project))
  const tracks = trip.tracks || []
  // Keep archive previews small even for a full day on the road.
  const lines = tracks
    .flatMap((t) => t.segments)
    .map((line) => {
      const step = Math.ceil(line.length / 180)
      return line
        .filter((_, i) => i % step === 0 || i === line.length - 1)
        .map(([lat, lon]) => project({ lat, lon }))
    })
  const dots = [...days.flat(), ...tracks.flatMap((t) => t.marks.map(project))]
  const points = [...dots, ...lines.flat()]
  const bounds = points.reduce(
    (box, p) => ({
      left: Math.min(box.left, p.x),
      right: Math.max(box.right, p.x),
      top: Math.min(box.top, p.y),
      bottom: Math.max(box.bottom, p.y),
    }),
    { left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity },
  )
  const { left, right, top, bottom } = bounds
  const scale = points.length
    ? Math.min(
        (w - 2 * padX) / Math.max(right - left, 0.002),
        (h - 2 * padY) / Math.max(bottom - top, 0.002),
      )
    : 750
  const cx = points.length ? (left + right) / 2 : 0
  const cy = points.length ? (top + bottom) / 2 : 0
  const x = (p) => (w / 2 + (p.x - cx) * scale).toFixed(1)
  const y = (p) => (h / 2 + (p.y - cy) * scale).toFixed(1)
  const stops = new Map()
  for (const p of dots) {
    const key = x(p) + '/' + y(p)
    if (!stops.get(key)?.visited) stops.set(key, p)
  }
  return { cos, cx, cy, scale, x, y, paths: [...days, ...lines], stops: [...stops.values()] }
}
