import { geoDistance, geoInterpolate } from 'd3-geo'
import { descent, earthRadius, ease, aperture } from './camera.js'

// Everything shares a single clock. The map underneath the cloud layer
// moves around the same centre as the destination on the sphere.
export function approach(city, from, radius, initialZoom, repeat = false, origin = {}) {
  const target = [city.lon, city.lat]
  const arc = geoInterpolate(from, target)
  const span = geoDistance(from, target)
  const flyTime = 0.26 + 0.17 * Math.min(span / 1.65, 1)
  const height = descent(city, radius, initialZoom, origin.distance)
  const start = performance.now()
  const duration = repeat ? 1210 : 1980 + Math.min(1, span / 1.6) * 230

  let map
  function sample(now, w, h, cx, cy) {
    const t = Math.max(0, Math.min(1, (now - start) / duration))
    const centre = arc(ease(t / flyTime))
    const push = ease((t - 0.11) / 0.89)
    const focalZoom = Math.exp(Math.log(initialZoom) * (1 - ease(t / 0.54)))
    const altitude = height(push)
    const distance = 1 + (altitude * focalZoom) / earthRadius
    const mobile = w <= 700
    const mx = w / 2 + (mobile ? 0 : 183),
      my = h / 2 - (mobile ? Math.min(h * 0.2, 190) : 0)
    const settle = ease(t / 0.6)
    const dx = (mx - cx) * settle + ((origin.x ?? cx) - cx) * (1 - settle),
      dy = (my - cy) * settle + ((origin.y ?? cy) - cy) * (1 - settle)
    const scale = 1 + 0.064 * (1 - ease((t - 0.61) / 0.39))
    return { t, point: centre, distance, zoom: focalZoom, dx, dy, mx, my, scale }
  }
  function sight(ctx, frame, x, y) {
    const { t, point, distance, zoom, mx, my, scale } = frame
    if (t > 0.45) {
      map ??= document.getElementById('map')
      if (map) {
        map.style.transformOrigin = mx + 'px ' + my + 'px'
        map.style.transform = 'scale(' + scale + ')'
      }
    }
    const opacity = ease((t - 0.08) / 0.17) * (1 - ease((t - 0.74) / 0.19))
    if (!opacity) return
    const lon = ((target[0] - point[0]) * Math.PI) / 180,
      lat = (target[1] * Math.PI) / 180
    const tilt = (point[1] * Math.PI) / 180
    const z = Math.cos(lat) * Math.cos(lon) * Math.cos(tilt) + Math.sin(lat) * Math.sin(tilt)
    if (z < 1 / distance) return
    const k = (aperture * radius * zoom) / (distance - z)
    const px = x + k * Math.cos(lat) * Math.sin(lon)
    const py = y - k * (Math.sin(lat) * Math.cos(tilt) - Math.cos(lat) * Math.cos(lon) * Math.sin(tilt))
    const lock = ease((t - 0.16) / 0.27)
    const r = 15 + 43 * (1 - lock) + 48 * ease((t - 0.69) / 0.25)
    ctx.save()
    ctx.globalAlpha = opacity
    ctx.translate(px, py)
    ctx.rotate(0.6 * (1 - lock))
    ctx.beginPath()
    for (let i = 0; i < 4; i++) {
      ctx.moveTo(-6, -r)
      ctx.lineTo(6, -r)
      ctx.moveTo(0, -r + 4)
      ctx.lineTo(0, -r - 5)
      ctx.rotate(Math.PI / 2)
    }
    ctx.lineWidth = 3
    ctx.strokeStyle = '#15182155'
    ctx.stroke()
    ctx.lineWidth = 1.4
    ctx.strokeStyle = 'white'
    ctx.stroke()
    ctx.beginPath()
    ctx.arc(0, 0, 4, 0, Math.PI * 2)
    ctx.fillStyle = '#ff0025'
    ctx.fill()
    ctx.stroke()
    ctx.restore()
  }
  function clear() {
    if (map) {
      map.style.transformOrigin = ''
      map.style.transform = ''
    }
  }
  return { start, duration, sample, sight, clear }
}
