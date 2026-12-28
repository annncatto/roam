// A small enthalpy model, run once by Vite. Heat enters a sheet of varying
// density. Material absorbs latent heat at the melting point before warming
// further. Capture a single contour of the advancing front in SVG units.
export function cutEdge() {
  const width = 136,
    height = 101
  const n = width * (height + 2)
  let seed = 0x10198
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  const heat = new Float32Array(n),
    temp = new Float32Array(n),
    latent = new Float32Array(n)
  // Correlated material variations at fibre and aggregate scales.
  const bands = [2, 5, 12].map((scale) => {
    const row = Math.ceil(width / scale) + 1
    const field = Float32Array.from(
      { length: row * (Math.ceil((height + 2) / scale) + 1) },
      () => random() - 0.5,
    )
    return (x, y) => field[Math.floor(y / scale) * row + Math.floor(x / scale)]
  })
  for (let y = 0; y < height + 2; y++) {
    // A directional heat source leaves a deep notch beside the station name.
    const at = 104 - 59 * Math.sin(Math.PI * (y / height) ** 0.87) + 7 * Math.cos(y * 0.082)
    for (let x = 0; x < width; x++) {
      const i = y * width + x
      const density = 2 + random() * 1.15 + 1.5 * bands[0](x, y) + bands[1](x, y) + bands[2](x, y)
      latent[i] = density
      heat[i] = x < at + 12 * bands[1](x, y) + 9 * bands[0](x, y) ? 0 : 16
    }
  }
  for (let step = 0; step < 107; step++) {
    for (let i = 0; i < n; i++) {
      const h = heat[i]
      temp[i] = h < 1 ? h : Math.max(1, h - latent[i])
    }
    for (let y = 1; y <= height; y++) {
      for (let x = 1; x < width - 1; x++) {
        const i = y * width + x
        heat[i] +=
          0.23 * (temp[i - 1] + temp[i + 1] - 2 * temp[i]) +
          0.009 * (temp[i - width] + temp[i + width] - 2 * temp[i])
      }
    }
  }
  const edge = []
  for (let y = 1; y <= height; y++) {
    let x = 1,
      i = y * width + 1
    while (x < width - 1 && heat[i] < 1 + latent[i] * 0.76) {
      i++
      x++
    }
    edge.push(x)
  }
  // Only the exposed strip is retained. Omit collinear vertices.
  let path = 'M-260 0H' + edge[0]
  for (let j = 1; j < height; j++) {
    if (j < height - 1 && edge[j] - edge[j - 1] === edge[j + 1] - edge[j]) continue
    path += 'L' + edge[j] + ' ' + Math.round((100 * j) / (height - 1))
  }
  return path + 'H-260Z'
}
