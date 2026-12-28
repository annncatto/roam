import { aperture, orbitDistance, radians } from './camera'

// Cache the inverse perspective projection. Auto-rotation then only changes
// the horizontal offset into the equirectangular Natural Earth raster.
export function terrain(redraw) {
  const source = new Image(),
    surface = document.createElement('canvas')
  const ctx = surface.getContext('2d')
  let pixels, key, offsets, frame, buffer, raw, palette
  // Grade the source once per theme. Preserve the relief detail in each band.
  function grade(style) {
    palette = style
    if (style === '0') {
      pixels = new Uint32Array(raw.buffer)
      return
    }
    const aerial = style === '1'
    const out = new Uint8ClampedArray(raw.length)
    const seaTint = aerial ? [82, 108, 138] : [168, 184, 202]
    const landTint = aerial ? [204, 205, 205] : [232, 233, 234]
    for (let i = 0; i < raw.length; i += 4) {
      const r = raw[i],
        g = raw[i + 1],
        b = raw[i + 2]
      const sea = b > r + 20 && b > g + 5
      const t = sea ? (g - 169) * 1.4 : ((r + 2 * g + b) / 4 - 196) * 1.26
      const v = sea ? seaTint : landTint
      out[i] = v[0] + t
      out[i + 1] = v[1] + t
      out[i + 2] = v[2] + t
      out[i + 3] = 255
    }
    pixels = new Uint32Array(out.buffer)
  }
  source.onload = () => {
    surface.width = source.width
    surface.height = source.height
    ctx.drawImage(source, 0, 0)
    raw = ctx.getImageData(0, 0, source.width, source.height).data
    redraw()
  }
  source.src = './terrain.webp'
  function prepare(n, latitude) {
    surface.width = surface.height = n
    frame = ctx.createImageData(n, n)
    buffer = new Uint32Array(frame.data.buffer)
    offsets = new Int32Array(n * n).fill(-1)
    const tilt = latitude * radians,
      c = Math.cos(tilt),
      s = Math.sin(tilt)
    const k = source.width / (2 * Math.PI)
    for (let row = 0; row < n; row++) {
      const y = 1 - (2 * row + 1) / n
      for (let col = 0; col < n; col++) {
        const x = (2 * col + 1) / n - 1,
          d = 1 - x * x - y * y
        if (d < 0) continue
        // Same near hit as perspective(orbitDistance).invert, kept in Cartesian
        // coordinates to undo the view tilt before converting to longitude/latitude.
        const t = aperture / (orbitDistance + Math.sqrt(d)),
          z = orbitDistance - aperture * t,
          lng = Math.atan2(t * x, c * z - s * t * y),
          lat = Math.asin(Math.max(-1, Math.min(1, c * t * y + s * z)))
        const v = Math.min(source.height - 1, Math.max(0, Math.floor(source.height / 2 - lat * k)))
        offsets[row * n + col] =
          v * source.width + (Math.floor(source.width / 2 + lng * k) & (source.width - 1))
      }
    }
  }
  return (target, x, y, r, lon, lat, fast) => {
    if (!raw) return false
    if (!pixels || palette !== document.body.dataset.style) grade(document.body.dataset.style)
    const n = Math.min(fast ? 400 : 1140, Math.round(r * 2.4))
    if (key !== n + ':' + lat) {
      key = n + ':' + lat
      prepare(n, lat)
    }
    const shift = Math.round((lon * source.width) / 360),
      mask = source.width - 1
    for (let i = 0; i < offsets.length; i++) {
      const start = offsets[i]
      if (start !== -1) buffer[i] = pixels[(start & ~mask) | ((start + shift) & mask)]
    }
    ctx.putImageData(frame, 0, 0)
    target.drawImage(surface, x - r, y - r, 2 * r, 2 * r)
    return true
  }
}
