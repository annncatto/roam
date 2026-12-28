import { chromium } from 'playwright'
import assert from 'node:assert/strict'

const url = new URL(process.env.URL || 'http://127.0.0.1:4173/')
assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || 'chrome' })
try {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    reducedMotion: 'reduce',
  })
  page.setDefaultTimeout(8000)
  let mode = 'normal',
    requests = 0,
    resume
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.route('**/*', async (route) => {
    const target = new URL(route.request().url())
    if (target.origin !== url.origin) return route.abort()
    if (target.pathname.includes('/borders/')) {
      requests++
      if (mode === 'unavailable') return route.fulfill({ status: 503 })
      if (mode === 'delayed')
        await new Promise((resolve) => {
          resume = resolve
        })
    }
    return route.continue()
  })
  const enter = async (city) => {
    await page.fill('#destination input', city)
    await page.keyboard.press('Enter')
    await page.locator('#planner .cal-root').waitFor()
  }
  const act = async (name) => page.tap('#planner [data-act="' + name + '"]')
  await page.goto(url.href)
  await page.waitForSelector('.pin')
  assert.equal(requests, 0)
  await enter('青岛')
  const outline = page.locator('#map .city-boundary')
  const overview = page.locator('#map.city-extent')
  await overview.waitFor()
  assert.equal(requests, 1)
  assert.equal(await outline.getAttribute('data-relation'), '3469133')
  assert.equal(await outline.evaluate((el) => getComputedStyle(el).pointerEvents), 'none')
  const frame = await outline.boundingBox(),
    card = await page.locator('#card').boundingBox()
  assert.ok(frame.width > 140 && frame.height > 140 && frame.y + frame.height < card.y)
  await act('next')
  await overview.waitFor({ state: 'hidden' })
  await act('overview')
  await overview.waitFor()
  await act('overview')
  await overview.waitFor({ state: 'hidden' })
  await act('home')
  mode = 'delayed'
  await enter('巴黎')
  await act('next')
  resume()
  await outline.waitFor({ state: 'attached' })
  assert.equal(await outline.getAttribute('data-relation'), '7444')
  assert.equal(await overview.count(), 0)
  await act('home')
  mode = 'unavailable'
  await enter('东京')
  await act('next')
  await act('overview')
  assert.equal(await outline.count(), 0)
  assert.equal(requests, 3)
  assert.deepEqual(errors, [])
  console.log('City outline, switching views, delayed and missing data passed')
} finally {
  await browser.close()
}
