import fragment from './earth.frag?raw'
import preview from './earth-preview.avif?inline'
import { radians } from './camera'

// Four bands of tileable noise for the brief close-range cloud pass.
function noise() {
  const n = 256,
    pixels = new Uint8Array(n * n * 4)
  let seed = 460
  for (let c = 0; c < 4; c++) {
    const k = 2 ** (c + 3),
      cell = n / k
    const data = Uint8Array.from({ length: k * k }, () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return seed >>> 24
    })
    const v = (x, y) => data[(x % k) + k * (y % k)]
    const smooth = (t) => t * t * (3 - 2 * t)
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        const x = Math.floor(i / cell),
          y = Math.floor(j / cell)
        const s = smooth((i % cell) / cell),
          t = smooth((j % cell) / cell)
        const mix = (dy) => v(x, y + dy) * (1 - s) + v(x + 1, y + dy) * s
        pixels[(j * n + i) * 4 + c] = mix(0) * (1 - t) + mix(1) * t
      }
  }
  return pixels
}

function load(url) {
  return fetch(url)
    .then((r) => {
      if (!r.ok) throw Error('Texture not available')
      return r.blob()
    })
    .then((blob) => createImageBitmap(blob))
}

const vertex = `#version 300 es
void main(){
 vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);
 gl_Position=vec4(p*2.-1.,0.,1.);
}`
function program(gl) {
  const p = gl.createProgram()
  for (const [type, text] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment.trim()],
  ]) {
    const shader = gl.createShader(type)
    gl.shaderSource(shader, text)
    gl.compileShader(shader)
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader))
    gl.attachShader(p, shader)
    gl.deleteShader(shader)
  }
  gl.linkProgram(p)
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(p))
  gl.useProgram(p)
  return p
}
export function createRenderer(canvas, redraw) {
  const gl = canvas.getContext('webgl2', {
    alpha: true,
    antialias: false,
    depth: false,
    premultipliedAlpha: true,
  })
  if (!gl) return null
  const compact =
    innerWidth < 740 || navigator.connection?.saveData || gl.getParameter(gl.MAX_TEXTURE_SIZE) < 3200
  const suffix = compact ? '-sm.avif' : '.avif'
  // The inline surface lets the sun and camera move before the large image arrives.
  const coarse = load(preview)
  const surface = load('./earth-day' + suffix)
  const atmosphere = load('./clouds' + suffix)
  const p = program(gl),
    params = {}
  const anisotropic = gl.getExtension('EXT_texture_filter_anisotropic')
  const samples = anisotropic
    ? Math.min(4, gl.getParameter(anisotropic.MAX_TEXTURE_MAX_ANISOTROPY_EXT))
    : 1
  // Reduce only the planet's render target after sustained missed frames.
  // The interaction canvas and text stay at native display resolution.
  let lastFrame = 0,
    missed = 0,
    steady = 0,
    quality = 1
  function scale(now, moving, width, height) {
    const gap = now - lastFrame
    lastFrame = now
    if (moving && gap > 0 && gap < 120) {
      missed = gap > 24 ? missed + 1 : Math.max(0, missed - 1)
      steady = gap < 19 ? steady + 1 : 0
      if (missed >= 6 && quality > 0.55) {
        quality = Math.max(0.55, quality - 0.15)
        missed = 0
      }
      if (steady >= 75 && quality < 1) {
        quality = Math.min(1, quality + 0.15)
        steady = 0
      }
    }
    const maximum = 4200000
    return Math.min(2, devicePixelRatio, Math.sqrt(maximum / (width * height))) * (moving ? quality : 1)
  }
  for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) {
    const name = gl.getActiveUniform(p, i).name
    params[name] = gl.getUniformLocation(p, name)
  }
  const single = (name, n) => gl.uniform1f(params[name], n)
  const textures = ['surfaceMap', 'cloudMap', 'noiseMap'].map((name, i) => {
    const obj = gl.createTexture()
    gl.activeTexture(gl.TEXTURE0 + i)
    gl.bindTexture(gl.TEXTURE_2D, obj)
    if (i < 2 && anisotropic)
      gl.texParameterf(gl.TEXTURE_2D, anisotropic.TEXTURE_MAX_ANISOTROPY_EXT, samples)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, i === 2 ? gl.REPEAT : gl.CLAMP_TO_EDGE)
    gl.uniform1i(params[name], i)
    const n = i === 2 ? 256 : 1
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA,
      n,
      n,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      i === 2 ? noise() : new Uint8Array(4),
    )
    gl.generateMipmap(gl.TEXTURE_2D)
    return obj
  })
  function upload(i, image) {
    if (disposed) {
      image.close?.()
      return
    }
    gl.activeTexture(gl.TEXTURE0 + i)
    gl.bindTexture(gl.TEXTURE_2D, textures[i])
    if (i === 1) gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, image)
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image)
    gl.generateMipmap(gl.TEXTURE_2D)
    image.close?.()
  }
  let ready = false,
    failed = false,
    disposed = false,
    clouds = Infinity
  coarse
    .then((data) => {
      if (ready || disposed || failed) {
        data.close?.()
        return
      }
      upload(0, data)
      ready = true
      redraw()
    })
    .catch(() => {})
  surface
    .then((data) => {
      upload(0, data)
      ready = true
      redraw()
    })
    .catch(() => {
      failed = !ready
      redraw()
    })
  atmosphere
    .then((data) => {
      upload(1, data)
      clouds = performance.now()
      redraw()
    })
    .catch(() => {})
  canvas.onwebglcontextlost = (e) => {
    e.preventDefault()
    ready = false
    failed = true
    redraw()
  }
  return {
    get failed() {
      return failed
    },
    dispose() {
      disposed = true
      canvas.width = canvas.height = 1
      canvas.onwebglcontextlost = null
      textures.forEach((t) => gl.deleteTexture(t))
      gl.useProgram(null)
      gl.deleteProgram(p)
    },
    draw({ width, height, cx, cy, lon, lat, focal, distance, sun, night, arrival, moving }) {
      if (!ready) return false
      // Keep fill rate bounded during camera motion on high-DPI displays.
      const ratio = scale(performance.now(), moving, width, height)
      const w = Math.round(width * ratio),
        h = Math.round(height * ratio)
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w
        canvas.height = h
        gl.viewport(0, 0, w, h)
      }
      gl.clear(gl.COLOR_BUFFER_BIT)
      const now = performance.now()
      gl.uniform2f(params.anchor, cx * ratio, (height - cy) * ratio)
      gl.uniform2f(params.viewAngles, lon * radians, lat * radians)
      gl.uniform1i(params.theme, Number(document.body.dataset.style))
      single('focal', focal * ratio)
      single('distanceToCenter', distance)
      single('clockTime', now * 0.001)
      gl.uniform3fv(params.sunlight, sun)
      single('night', night)
      single('arrival', arrival)
      single(
        'cloudAlpha',
        clouds === Infinity ? 0 : moving ? Math.min(1, Math.max(0, (now - clouds) / 270)) : 1,
      )

      // The daylight haze fades out before the crop. The sun and the
      // descent's cloud pass both need the full viewport.
      const halo = 1 + 200 / 6371
      if (night === 0 && arrival <= 0.225 && distance > halo) {
        const edge = (ratio * focal * halo) / Math.sqrt(distance * distance - halo * halo) + 2
        const x = cx * ratio,
          y = (height - cy) * ratio
        const left = Math.max(0, Math.floor(x - edge)),
          bottom = Math.max(0, Math.floor(y - edge))
        gl.enable(gl.SCISSOR_TEST)
        gl.scissor(
          left,
          bottom,
          Math.max(0, Math.min(w, Math.ceil(x + edge)) - left),
          Math.max(0, Math.min(h, Math.ceil(y + edge)) - bottom),
        )
      }
      gl.drawArrays(gl.TRIANGLES, 0, 3)
      gl.disable(gl.SCISSOR_TEST)
      return true
    },
  }
}
