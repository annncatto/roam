import { aperture, ease } from './camera.js'

// Elapsed time here counts only unattended time on the globe. Two slow
// frequencies keep a single continuous camera path through repeated orbits.
export function drift(seconds) {
  const tide = 0.5 + 0.5 * Math.sin(seconds * 0.171 - 0.92 + 0.19 * Math.sin(0.11 * seconds))
  return {
    proximity: tide * (0.974 + 0.026 * Math.cos(0.103 * seconds - 1.47)),
    longitude: seconds * 1.9 + 7 * Math.sin(seconds * 0.115),
    latitude: 6 * Math.sin(seconds * 0.156),
  }
}

// The projection stays circular even when its centre is beyond the screen.
// Bending the track towards the far edge preserves the left reading column.
export function orbitPose(s, w, h, cx, cy, r, zoom = 1, seconds = 0) {
  const compact = w <= 700 || cx <= w * 0.51
  const near = compact ? Math.max(0.94 * h, 0.9 * w) : Math.max(0.91 * w, 1.07 * h)
  const radius = r * (near / r) ** s
  const focal = aperture * r * ((near * 0.96) / (aperture * r)) ** s
  const distance = Math.hypot(1, focal / radius)
  const shift = (radius - r) / (near - r)
  const tilt = (compact ? 0.2 : 0.49) + 0.055 * Math.sin(seconds * 0.13)
  const x = cx + shift * (compact ? near * tilt : 1.06 * w - cx + w * 0.022 * Math.sin(seconds * 0.181))
  const horizon = compact ? Math.max(148, h * 0.26) : 0.114 * h
  const y =
    cy +
    shift * (near + horizon - cy) -
    h * 0.07 * Math.sin(Math.PI * s) +
    h * 0.018 * shift * Math.sin(seconds * 0.19)
  const heading = -0.997 + (0.997 - tilt) * ease(s)
  const sun = solarDirection(s, heading, focal, radius, seconds)
  return { x, y, distance, focal: focal * zoom, radius: radius * zoom, sun }
}

// Parameterise the visible solar disc by its distance above the tangent
// in image space. Using tan(angle) directly made it accelerate off-screen.
export function solarDirection(s, heading, focal, radius, seconds) {
  const gap = -0.015 + (0.026 + 0.005 * Math.sin(seconds * 0.39)) * ease((s - 0.74) / 0.25)
  const tangent = Math.atan(radius / focal + gap)
  const beta = tangent + (Math.PI - 0.82 - tangent) * ease((0.67 - s) / 0.52)
  const light = Math.sin(beta)
  return [Math.sin(heading) * light, Math.cos(heading) * light, -Math.cos(beta)]
}
