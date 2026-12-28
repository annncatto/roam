import assert from 'node:assert/strict'
import { chromium } from 'playwright'
// MOBILE=1 uses a touch phone. W=390 H=844 DPR=2 selects the same mode.
const width = Number(process.env.W || (process.env.MOBILE ? 390 : 1920))
const mobile = width <= 700 || !!process.env.MOBILE
const browser = await chromium.launch({
  channel: process.env.CHROME_CHANNEL || 'chrome',
  args: process.env.SW ? [] : ['--enable-gpu', '--disable-backgrounding-occluded-windows'],
})
const page = await browser.newPage({
  viewport: { width, height: Number(process.env.H || (mobile ? 844 : 1080)) },
  isMobile: mobile,
  hasTouch: mobile,
  deviceScaleFactor: Number(process.env.DPR || (mobile ? 2 : 1)),
})
const errors = []
page.on('pageerror', (err) => errors.push(err.message))
await page.addInitScript(() => {
  window.draws = []
  window.flatDraws = []
  window.webglRequests = 0
  const get = HTMLCanvasElement.prototype.getContext
  HTMLCanvasElement.prototype.getContext = function (type, ...args) {
    if ((this.id === 'planet' || this.id === 'controls') && type.includes('webgl'))
      window.webglRequests++
    return get.call(this, type, ...args)
  }
  // A flat map redraws on demand. Measure the actual canvas updates rather
  // than a continuous animation loop introduced by the benchmark itself.
  const clear = CanvasRenderingContext2D.prototype.clearRect
  CanvasRenderingContext2D.prototype.clearRect = function (...args) {
    if (this.canvas.id === 'controls' && document.getElementById('globe').classList.contains('flat'))
      window.flatDraws.push([
        performance.now(),
        this.canvas.width,
        this.canvas.height,
        window.phase || 'initial',
      ])
    return clear.apply(this, args)
  }
  if (!window.WebGL2RenderingContext) return
  const draw = WebGL2RenderingContext.prototype.drawArrays
  const remove = WebGL2RenderingContext.prototype.deleteTexture
  window.released = 0
  WebGL2RenderingContext.prototype.deleteTexture = function (...args) {
    if (this.canvas.id === 'planet') window.released++
    return remove.apply(this, args)
  }
  WebGL2RenderingContext.prototype.drawArrays = function (...args) {
    if (this.canvas.id === 'planet')
      draws.push([
        performance.now(),
        this.canvas.width,
        this.canvas.height,
        document.body.classList.contains('depart')
          ? 'landing'
          : document.querySelector('.sunrise').getAttribute('aria-pressed') === 'true'
            ? 'close'
            : 'idle',
      ])
    return draw.apply(this, args)
  }
})
if (process.env.SLOW_TEXTURES) {
  await page.route('**/earth-day*.avif', async (route) => {
    await page.waitForTimeout(3200)
    await route.continue()
  })
}
await page.goto(process.env.URL || 'http://127.0.0.1:4173/', { waitUntil: 'domcontentloaded' })
await page.waitForSelector('.pin')
const flat = await page.isVisible('#globe.flat')
if (width <= 700) assert.ok(flat, 'Expected the flat phone map')
if (flat)
  await page.evaluate(() => {
    window.phase = 'idle'
  })
await page.waitForTimeout(2400)
const resources = await page.evaluate(() =>
  performance.getEntriesByType('resource').map((r) => [r.name.split('/').at(-1), r.encodedBodySize]),
)
console.log(
  'Initial resource bytes (excluding HTML)',
  resources.reduce((sum, r) => sum + r[1], 0),
  resources,
)
if (process.env.SLOW_TEXTURES) await page.unrouteAll({ behavior: 'wait' })

try {
  if (flat) await measureFlat()
  else await measureGlobe()
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}

function report(frames, label) {
  const data = frames.filter((d) => d[3] === label)
  const t = data
    .slice(1)
    .map(([time], i) => time - data[i][0])
    .sort((x, y) => x - y)
  if (t.length < 2) {
    console.log(label, 'frames', data.length)
    return
  }
  console.log(
    label,
    't0',
    data[0][0].toFixed(0),
    't1',
    data.at(-1)[0].toFixed(0),
    'frames',
    data.length,
    'fps',
    ((t.length * 1000) / (data.at(-1)[0] - data[0][0])).toFixed(1),
    'p50',
    t[Math.floor(t.length * 0.5)].toFixed(2),
    'p95',
    t[Math.floor(t.length * 0.95)].toFixed(2),
    'max',
    t.at(-1).toFixed(2),
    'px',
    [...new Set(data.map(([_, w, h]) => w + 'x' + h))],
  )
}

async function measureFlat() {
  assert.ok(await page.isVisible('#controls'))
  assert.equal(await page.isVisible('#planet'), false)
  assert.equal(await page.isVisible('.sunrise'), false)
  const [x, y, span] = await page.evaluate(() => {
    const canvas = document.getElementById('controls')
    const rect = canvas.getBoundingClientRect()
    for (const v of [0.5, 0.4, 0.6]) {
      for (const u of [0.72, 0.64, 0.8]) {
        const x = rect.left + rect.width * u,
          y = rect.top + rect.height * v
        if (document.elementFromPoint(x, y) === canvas) return [x, y, rect.width * 0.4]
      }
    }
    throw Error('No clear space to drag the map')
  })
  const input = await page.context().newCDPSession(page)
  await page.evaluate(() => {
    window.phase = 'pan'
  })
  // Waiting for each DevTools acknowledgement serializes touch moves at
  // roughly 30 Hz, even on a display that can redraw at 60 Hz.
  const touch = (type, touchPoints) => input.send('Input.dispatchTouchEvent', { type, touchPoints })
  await touch('touchStart', [{ x, y }])
  const moves = []
  for (let i = 1; i <= 40; i++) {
    await new Promise((resolve) => setTimeout(resolve, 16))
    moves.push(touch('touchMove', [{ x: x - (span * i) / 40, y }]))
  }
  await Promise.all(moves)
  await touch('touchEnd', [])
  await input.detach()
  await page.waitForTimeout(200)
  await page.evaluate(() => {
    window.phase = 'zoom'
  })
  await page.tap('#globe .zoom button:first-child')
  await page.waitForTimeout(650)
  const frames = await page.evaluate(() => window.flatDraws)
  assert.ok(
    frames.some((f) => f[3] === 'pan'),
    'The pan did not redraw the map',
  )
  assert.ok(
    frames.some((f) => f[3] === 'zoom'),
    'The zoom did not redraw the map',
  )
  console.log('First flat map draw (ms)', frames[0][0].toFixed(1))
  for (const phase of ['idle', 'pan', 'zoom']) report(frames, phase)
  await page.fill('#destination input', '青岛')
  await page.keyboard.press('Enter')
  await page.waitForSelector('#globe[hidden]', { state: 'attached' })
  await page.waitForSelector('.cal-root')
  const paused = await page.evaluate(() => window.flatDraws.length)
  await page.setViewportSize({ ...page.viewportSize(), width: width - 10 })
  await page.waitForTimeout(350)
  assert.equal(
    await page.evaluate(() => window.flatDraws.length),
    paused,
    'Flat map redrew while hidden',
  )
  await page.tap('[data-act=home]')
  await page.waitForSelector('#globe.flat .pin')
  await page.waitForFunction((n) => window.flatDraws.length > n, paused)
  assert.equal(await page.evaluate(() => window.webglRequests), 0, 'Phone requested WebGL')
  const textures = await page.evaluate(
    () =>
      performance
        .getEntriesByType('resource')
        .filter((r) => /\/(?:clouds|earth-day)(?:-sm)?\.avif/.test(r.name)).length,
  )
  assert.equal(textures, 0, 'Phone requested planet textures')
  console.log('Flat map paused and resumed without WebGL or planet textures')
}

async function measureGlobe() {
  await page.click('.sunrise')
  await page.waitForSelector('#globe.dusk')
  await page.waitForTimeout(1700)
  assert.ok(await page.isVisible('#destination input'))
  assert.ok(await page.isVisible('.brand'))
  await page.fill('#destination input', '青岛')
  await page.keyboard.press('Enter')
  await page.waitForSelector('#globe[hidden]', { state: 'attached' })
  console.log(
    await page.evaluate(() => {
      const gl = document.querySelector('#planet').getContext('webgl2')
      const info = gl?.getExtension('WEBGL_debug_renderer_info')
      return info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : 'Renderer unavailable'
    }),
  )
  const frames = await page.evaluate(() => window.draws)
  for (const label of ['close', 'idle', 'landing']) report(frames, label)

  assert.ok(
    frames.some((d) => d[3] === 'close'),
    'The close orbit did not render with WebGL',
  )
  assert.ok(
    frames.some((d) => d[3] === 'landing'),
    'The landing did not render with WebGL',
  )
  await page.waitForSelector('.cal-root')
  await page.click('[data-act=next]')
  await page.click('[data-act=next]')
  await page.click('[data-act=next]')
  await page.waitForSelector('.daybar')
  await page.setViewportSize({ ...page.viewportSize(), width: width + 10 })
  await page.click('[data-act=in]')
  await page.waitForFunction(() => window.released >= 3, null, { timeout: 16000 })
  const count = await page.evaluate(() => window.draws.length)
  console.log('WebGL draws while planning', count - frames.length)
  assert.equal(count, frames.length)
  await page.click('[data-act=home]')
  await page.waitForFunction((n) => window.draws.length > n, count)
  console.log('Textures released, rendering resumed on return')
  // The skip should belong to the flight even when an interactive marker
  // has already loaded at the same screen position.
  for (const method of ['wheel', 'click', 'Escape']) {
    await page.fill('#destination input', '东京')
    await page.keyboard.press('Enter')
    await page.waitForSelector('body.depart #planner[inert]', { state: 'attached', timeout: 2500 })
    const [x, y] = await page.evaluate(() => [innerWidth * 0.56, innerHeight * 0.325])
    await page.mouse.move(x, y)
    if (method === 'Escape') await page.keyboard.press(method)
    else if (method === 'wheel') await page.mouse.wheel(0, -100)
    else await page.mouse.click(x, y)
    await page.waitForSelector('#globe[hidden]', { state: 'attached', timeout: 900 })
    assert.equal(await page.locator('dialog[open]').count(), 0)
    assert.equal(await page.locator('#planner[inert]').count(), 0)
    await page.click('[data-act=home]')
  }
  console.log('Wheel, tap and Escape interrupted descent without selecting a place')
}
