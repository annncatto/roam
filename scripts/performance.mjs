import assert from 'node:assert/strict'
import { chromium } from 'playwright'
const browser = await chromium.launch({
  channel: process.env.CHROME_CHANNEL || 'chrome',
  args: process.env.SW ? [] : ['--enable-gpu', '--disable-backgrounding-occluded-windows'],
})
const page = await browser.newPage({
  viewport: { width: Number(process.env.W || 1920), height: Number(process.env.H || 1080) },
  deviceScaleFactor: Number(process.env.DPR || 1),
})
page.on('pageerror', console.error)
await page.addInitScript(() => {
  const draw = WebGL2RenderingContext.prototype.drawArrays
  window.draws = []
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
for (const label of ['close', 'idle', 'landing']) {
  const data = frames.filter((d) => d[3] === label)
  const t = data
    .slice(1)
    .map(([time], i) => time - data[i][0])
    .sort((x, y) => x - y)
  if (!t.length) {
    console.log('no frames')
    continue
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
await page.setViewportSize({ ...page.viewportSize(), width: page.viewportSize().width - 10 })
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
await browser.close()
