// The unit sphere is viewed from (0,0,distance), looking down the -Z axis.
// The same ray/sphere intersection runs in earth.frag and in the picking code.
export const earthRadius = 6371
export const orbitDistance = 5
export const aperture = Math.sqrt(orbitDistance ** 2 - 1)
export const radians = Math.PI / 180
export function perspective(distance) {
  const f = Math.sqrt(distance ** 2 - 1)
  function project(lambda, phi) {
    const c = Math.cos(phi)
    const scale = f / (distance - c * Math.cos(lambda))
    return [c * Math.sin(lambda) * scale, Math.sin(phi) * scale]
  }
  project.invert = (x, y) => {
    const rho = Math.hypot(x, y)
    const t = f / (distance + Math.sqrt(Math.max(0, 1 - rho * rho)))
    return [Math.atan2(t * x, distance - f * t), Math.asin(Math.min(1, Math.max(-1, t * y)))]
  }
  return project
}
export const clamp01 = (t) => Math.min(Math.max(t, 0), 1)
// Minimum-jerk profile, with zero velocity and acceleration at both ends.
export function ease(t) {
  const x = clamp01(t)
  return x * x * x * (10 + x * (-15 + 6 * x))
}
export function descent(city, radius, zoom = 1, startDistance = orbitDistance) {
  const pixelsPerKm =
    (256 * 2 ** (city.zoom || 12)) / (2 * Math.PI * earthRadius * Math.cos(city.lat * radians))
  // Match the local tangent plane to the Mercator map's scale at the final latitude.
  const finalAltitude = (aperture * radius) / pixelsPerKm
  return (t) =>
    Math.exp(
      Math.log((earthRadius * (startDistance - 1)) / zoom) * (1 - t) + Math.log(finalAltitude) * t,
    )
}

// Solve the camera latitude first so the point under the cursor keeps the
// same world latitude. Then align its longitude, including at high latitudes.
export function anchoredRotation([lng, lat], x, y, previousLatitude, distance = orbitDistance) {
  const [lambda, phi] = perspective(distance).invert(x, y)
  const px = Math.cos(phi) * Math.sin(lambda),
    py = Math.sin(phi),
    pz = Math.cos(phi) * Math.cos(lambda)
  const rise = Math.asin(Math.max(-1, Math.min(1, Math.sin(lat * radians) / Math.hypot(py, pz))))
  const offset = Math.atan2(py, pz)
  const roots = [rise, Math.PI - rise, -Math.PI - rise].map((theta) => (theta - offset) / radians)
  const best = roots.reduce((a, b) =>
    Math.abs(a - previousLatitude) < Math.abs(b - previousLatitude) ? a : b,
  )
  const tilt = Math.min(80, Math.max(-80, best))
  return [
    lng - Math.atan2(px, pz * Math.cos(tilt * radians) - py * Math.sin(tilt * radians)) / radians,
    tilt,
  ]
}
