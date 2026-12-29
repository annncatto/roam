// URL=http://127.0.0.1:4193/ node scripts/city-pins.mjs
import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const url = new URL(process.env.URL || 'http://127.0.0.1:4193/')
assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))

async function check(browser, width, height, touch, rotating = false) {
  const page = await browser.newPage({
    viewport: { width, height },
    deviceScaleFactor: touch ? 2 : 1,
    isMobile: touch,
    hasTouch: touch,
    reducedMotion: rotating ? 'no-preference' : 'reduce',
    serviceWorkers: 'block',
  })
  page.setDefaultTimeout(8000)
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.route('**/*', (r) =>
    new URL(r.request().url()).origin === url.origin ? r.continue() : r.abort(),
  )
  // The phone's dots are drawn on the canvas, vertically aligned with their labels.
  if (width <= 700)
    await page.addInitScript(() => {
      const ctx = CanvasRenderingContext2D.prototype
      const arc = ctx.arc
      ctx.arc = function (x, y, ...args) {
        if (this.canvas.id === 'controls') (this.canvas.dots ??= new Map()).set(Math.round(x), y)
        return arc.call(this, x, y, ...args)
      }
    })
  await page.goto(url.href, { waitUntil: 'domcontentloaded' })
  const pins = page.locator('#pins .pin')
  await pins.first().waitFor()
  const names = await pins.allTextContents()
  assert.ok(names.includes('东京'))
  if (rotating) {
    const initial = await pins.first().evaluate((el) => el.style.transform)
    await page.waitForFunction(
      (start) => document.querySelector('.pin').style.transform !== start,
      initial,
    )
  }
  const city = (name) => page.locator('#pins').getByRole('button', { name, exact: true })
  const calendar = async (name) => {
    await page.waitForSelector('#planner .cal-root, #destination .results button')
    assert.equal(await page.isVisible('#destination .results'), false, name + ' opened a country list')
    await page.locator('#planner .cal-root').waitFor()
    assert.equal(await page.locator('#planner .city-name').innerText(), name)
    await page.click('#planner [data-act=home]')
    await pins.first().waitFor()
  }
  for (const name of rotating ? ['东京'] : names) {
    for (const dot of rotating ? [true] : [false, true]) {
      const [x, y] = await city(name).evaluate((button, dot) => {
        const target = dot ? button.querySelector('b') : button.querySelector('span')
        const rect = (target || button).getBoundingClientRect()
        const x = rect.left + rect.width / 2
        if (target) return [x, rect.top + rect.height / 2]
        const map = document.getElementById('controls')
        const frame = map.getBoundingClientRect()
        return [x, frame.top + map.dots.get(Math.round(x - frame.left))]
      }, dot)
      if (touch) await page.touchscreen.tap(x, y)
      else await page.mouse.click(x, y, { delay: 90 })
      await calendar(name)
    }
  }
  if (!rotating) {
    await city('东京').press('Enter')
    await calendar('东京')
    const before = await city('东京').boundingBox()
    const x = before.x + before.width / 2
    const y = before.y + before.height / 2
    if (touch) {
      const client = await page.context().newCDPSession(page)
      const send = (type, touchPoints) => client.send('Input.dispatchTouchEvent', { type, touchPoints })
      await send('touchStart', [{ x, y }])
      await send('touchMove', [{ x: x - 52, y }])
      await send('touchEnd', [])
      await client.detach()
    } else {
      await page.mouse.move(x, y)
      await page.mouse.down()
      await page.mouse.move(x - 52, y, { steps: 5 })
      await page.mouse.up()
    }
    await page.waitForFunction((x) => {
      const pin = [...document.querySelectorAll('.pin')].find((p) => p.textContent === '东京')
      return !pin || Math.abs(pin.getBoundingClientRect().left - x) > 8
    }, before.x)
    assert.equal(await page.locator('#planner:visible, #destination .results:visible').count(), 0)
    if (width === 1440) {
      await page.click('.reset')
      await page.waitForFunction((x) => {
        const pin = [...document.querySelectorAll('.pin')].find((p) => p.textContent === '东京')
        return pin && Math.abs(pin.getBoundingClientRect().left - x) < 1
      }, before.x)
      await page.mouse.click(1105, 350)
      await page.locator('#destination .results button').first().waitFor()
      assert.match(await page.locator('#destination .results').innerText(), /中国/)
    }
  }
  assert.deepEqual(errors, [])
  console.log(width + '×' + height, rotating ? 'rotating globe' : names.join(' · '), 'passed')
  await page.close()
}

const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || 'chrome' })
try {
  await check(browser, 1440, 900, false)
  await check(browser, 390, 844, true)
  await check(browser, 820, 1180, true)
  await check(browser, 1440, 900, false, true)
} finally {
  await browser.close()
}
