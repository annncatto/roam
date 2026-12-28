// URL=http://127.0.0.1:4207/ node scripts/phone-map.mjs
import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const url = new URL(process.env.URL || 'http://127.0.0.1:4207/')
assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(url.hostname), 'Use a local preview URL')
const preview = new URL('./routes/home.json', url)
const items = ['青岛', '东京'].map((city, i) => ({
  number: i + 1,
  author: 'traveler',
  city,
  days: 2,
  stops: 6,
  start: '2028-05-02',
  path: '',
  dots: [],
}))

async function layout(page) {
  const { width, height } = page.viewportSize()
  const size = `${width}×${height}`
  await page.waitForSelector('#globe.flat #controls')
  await page.waitForSelector('#homeRoutes [data-issue]')
  await page.waitForSelector('#globe .pin')
  await page.evaluate(async () => {
    await document.fonts.ready
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  })
  assert.equal(await page.locator('.sunrise:visible, #planet:visible').count(), 0, size)
  const boxes = await page
    .locator('#globe button:visible, #destination form:visible')
    .evaluateAll((els) =>
      els.map((el) => {
        const rect = el.getBoundingClientRect()
        const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)
        const name = el.ariaLabel || el.textContent.trim() || el.tagName
        return { ...rect.toJSON(), name, reachable: el.contains(hit) }
      }),
    )
  for (const [i, a] of boxes.entries()) {
    assert.ok(a.reachable, `${size} blocked: ${a.name}`)
    assert.ok(
      a.x >= -1 && a.y >= -1 && a.right <= width + 1 && a.bottom <= height + 1,
      `${size} clipped: ${a.name}`,
    )
    for (const b of boxes.slice(i + 1)) {
      const dx = Math.min(a.right, b.right) - Math.max(a.x, b.x)
      const dy = Math.min(a.bottom, b.bottom) - Math.max(a.y, b.y)
      assert.ok(Math.min(dx, dy) < 6, `${size} overlap: ${a.name} / ${b.name}`)
    }
  }
}

async function zoomAndReset(page) {
  // Compare the map alone, ignoring DOM labels and small antialiasing differences.
  await page.locator('#controls').evaluate((map) => {
    const sample = new OffscreenCanvas(96, 64).getContext('2d', { willReadFrequently: true })
    const pixels = (factor = 1) => {
      const w = map.width / factor,
        h = map.height / factor
      sample.clearRect(0, 0, 96, 64)
      sample.drawImage(map, (map.width - w) / 2, (map.height - h) / 2, w, h, 0, 0, 96, 64)
      return sample.getImageData(0, 0, 96, 64).data
    }
    const original = pixels(),
      doubled = pixels(2)
    window.mapDifference = (expected = original) =>
      pixels().reduce((sum, v, i) => sum + (Math.abs(v - expected[i]) > 3), 0) / expected.length
    // A twofold pinch should resemble the enlarged center more than a translated map.
    window.zoomedIn = () => window.mapDifference(doubled) < window.mapDifference() / 2
  })
  await page.tap('.zoom [aria-label="放大"]')
  await page.waitForFunction(() => window.mapDifference() > 0.02)
  await page.tap('.reset')
  await page.waitForFunction(() => window.mapDifference() < 0.01)
}

async function pinch(page) {
  const { x, y, width, height } = await page.locator('#controls').boundingBox()
  const input = await page.context().newCDPSession(page)
  const touch = (type, distance) =>
    input.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: distance
        ? [-1, 1].map((side, id) => ({ id, x: x + width / 2 + side * distance, y: y + height / 2 }))
        : [],
    })
  try {
    await touch('touchStart', 40)
    for (const radius of [50, 60, 70, 80]) await touch('touchMove', radius)
    await page.waitForFunction(() => window.zoomedIn())
    assert.equal(await page.evaluate(() => visualViewport.scale), 1, 'Pinch zoomed the browser')
    for (const radius of [70, 60, 50, 40]) await touch('touchMove', radius)
    await touch('touchEnd')
    await page.waitForFunction(() => window.mapDifference() < 0.01)
    assert.equal(await page.isVisible('#destination .results'), false, 'Pinch triggered a country tap')
  } finally {
    await input.detach()
  }
}

async function chooseCity(page) {
  const { x, y, width, height } = await page.locator('#controls').boundingBox()
  // Inland China, away from the overview pins.
  await page.touchscreen.tap(x + width * 0.78, y + height / 2 - width * 0.03)
  const choices = page.locator('#destination .results button')
  await choices.first().waitFor()
  const codes = await choices.locator('b').allTextContents()
  assert.ok(codes.length > 1 && codes.every((code) => code === 'CN'), 'Expected Chinese cities')
  const city = await choices
    .first()
    .locator('span')
    .evaluate((el) => el.firstChild.textContent.trim())
  await choices.first().tap()
  await page.waitForSelector('#planner .cal-root')
  assert.equal(await page.locator('#planner .city-name').innerText(), city)
  await page.tap('#planner [data-act=home]')
  await layout(page)
  await page.waitForFunction(() => window.mapDifference() < 0.01)
}

async function check(browser, width, height) {
  const page = await browser.newPage({
    viewport: { width, height },
    isMobile: true,
    hasTouch: true,
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
  })
  page.setDefaultTimeout(8000)
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.addInitScript(() => {
    window.glAttempts = []
    for (const type of [HTMLCanvasElement, OffscreenCanvas]) {
      const getContext = type.prototype.getContext
      type.prototype.getContext = function (kind, ...args) {
        if (/webgl/i.test(kind)) window.glAttempts.push(kind)
        return getContext.call(this, kind, ...args)
      }
    }
  })
  await page.route('**/*', (route) => {
    const request = route.request()
    const target = new URL(request.url())
    if (/\/(earth-day|earth-preview|clouds|terrain)[^/]*\.(avif|webp)$/i.test(target.pathname)) {
      errors.push('Unexpected texture ' + target.pathname)
      return route.abort()
    }
    if (target.origin !== url.origin || request.method() !== 'GET') return route.abort()
    if (target.pathname === preview.pathname) return route.fulfill({ json: { items } })
    return route.continue()
  })
  await page.goto(url.href)
  await layout(page)
  await zoomAndReset(page)
  if (width === 390) {
    await pinch(page)
    await chooseCity(page)
    await page.setViewportSize({ width: height, height: width })
    await layout(page)
    await zoomAndReset(page)
    await page.setViewportSize({ width, height })
    await layout(page)
  }
  assert.deepEqual(await page.evaluate(() => window.glAttempts), [])
  assert.deepEqual(errors, [])
  console.log(`${width}×${height} flat map passed`)
  await page.close()
}

const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || 'chrome' })
try {
  await check(browser, 320, 568)
  await check(browser, 390, 844)
  await check(browser, 844, 390)
} finally {
  await browser.close()
}
