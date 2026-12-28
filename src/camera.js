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
export function descent(city, radius) {
  const pixelsPerKm =
    (256 * 2 ** (city.zoom || 12)) / (2 * Math.PI * earthRadius * Math.cos(city.lat * radians))
  // Match the local tangent plane to the Mercator map's scale at the final latitude.
  const finalAltitude = (aperture * radius) / pixelsPerKm
  return (t) =>
    Math.exp(Math.log(earthRadius * (orbitDistance - 1)) * (1 - t) + Math.log(finalAltitude) * t)
}
