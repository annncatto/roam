import { aperture, ease, orbitDistance } from './camera.js'

// Pull out from a tangent view. Keep the upper limb in frame as its radius
// shrinks, then ease the optical axis onto the interactive globe.
export function orbitPose(t, w, h, cx, cy, r) {
  const depart = ease((t - 0.095) / 0.84)
  const swing = ease(t / 0.94)
  const near = Math.max(w * 1.46, h * 1.32)
  const radius = r * (near / r) ** (1 - depart)
  const focal = aperture * r * (Math.min(h * 2.2, near * 0.78) / (aperture * r)) ** (1 - depart)
  const distance = Math.hypot(1, focal / radius)
  const startX = w * 0.61 - near * 0.165
  const top = h * (0.354 - 0.055 * ease(t / 0.42))
  return {
    x: startX + (cx - startX) * swing,
    y: radius + top + (cy - r - top) * ease((t - 0.24) / 0.72),
    focal,
    distance,
    yaw: 42 * (1 - swing),
    pitch: -20 * (1 - swing),
  }
}

export const dawn = 0.205
export const openingTime = 3880
export function fullPose(x, y, r, zoom) {
  return { x, y, focal: r * aperture * zoom, distance: orbitDistance, yaw: 0, pitch: 0 }
}
