import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const url = new URL(process.env.URL || 'http://127.0.0.1:4207/')
const trip = {
  id: 'viewport',
  city: { name: '青岛', en: 'Qingdao', code: 'CN', country: '中国', lat: 36.0663, lon: 120.355 },
  start: '2028-05-02',
  end: '2028-05-02',
  hotels: [],
  day: 0,
  days: [
    [
      { id: 'station', name: '青岛站', kind: 'station', lat: 36.06417, lon: 120.3075 },
      { id: 'pier', name: '栈桥', kind: 'spot', lat: 36.060636, lon: 120.314611 },
    ],
  ],
}
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y)

async function check(browser, width, height) {
  const mobile = width < 700
  const page = await browser.newPage({
    viewport: { width, height },
    isMobile: mobile,
    hasTouch: mobile,
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
  })
  page.setDefaultTimeout(8000)
  let sourceReads = 0
  await page.route(/^https?:/, (route) => {
    const target = new URL(route.request().url())
    if (target.origin === url.origin) return route.continue()
    if (target.hostname !== 'tiles.openfreemap.org') return route.abort()
    const headers = { 'Access-Control-Allow-Origin': '*' }
    if (target.pathname === '/planet' && ++sourceReads === 1)
      return route.fulfill({ headers, status: 503 })
    if (target.pathname === '/planet')
      return route.fulfill({ headers, json: { tiles: [target.origin + '/empty/{z}/{x}/{y}.pbf'] } })
    return route.fulfill({ headers, body: Buffer.alloc(0), contentType: 'application/x-protobuf' })
  })
  const click = (selector) => (mobile ? page.tap(selector) : page.click(selector))
  const pin = (name) =>
    page.locator(`#map:not(.gliding) .point.planned[title="${name}"]`).evaluate((el) => {
      const { x, y, width, height } = el.getBoundingClientRect()
      return { x: x + width / 2, y: y + height / 2 }
    })
  await page.goto(url.href)
  await page.evaluate((t) => localStorage.setItem('roam.trips.v1', JSON.stringify([t])), trip)
  await click('.trips')
  await click('#modal .choice[data-i="0"]')
  await page.waitForSelector('canvas.leaflet-tile-loaded')
  assert.equal(sourceReads, 2, 'recover transient errors without losing roads')
  const a = await pin('青岛站'),
    b = await pin('栈桥')

  await click('[data-act=find-spot]')
  await click('.find [data-act=pin]')
  const target = { x: Math.round(width * 0.65), y: Math.round(height * 0.33) }
  if (mobile) await page.touchscreen.tap(target.x, target.y)
  else await page.mouse.click(target.x, target.y)
  await page.fill('#modal input.manual', '散步点')
  await click('#modal .primary')
  await click('[data-act=add-places]')
  assert.ok(distance(target, await pin('散步点')) <= 1.5, 'manual pin should stay under the tap')
  assert.deepEqual(await pin('青岛站'), a)
  assert.deepEqual(await pin('栈桥'), b)

  await click('[data-act=find-spot]')
  await page.fill('.find input', '五四广场')
  await click('.choices [data-place]:has-text("五四广场")')
  await click('[data-act=add-places]')
  const last = await pin('五四广场')
  const c = await pin('青岛站'),
    d = await pin('栈桥')
  assert.ok(last.x > 0 && last.x < width && last.y > 0 && last.y < height)
  assert.ok(distance(a, c) > 20, 'far pin should pan the map')
  assert.ok(Math.abs(distance(a, b) - distance(c, d)) <= 1.5, 'pan should preserve scale')

  await click('.leg[data-act=leg-1]')
  await page.waitForSelector('.pair-card')
  assert.ok(distance(c, await pin('青岛站')) > 20, 'preview should move to the first pair')
  await click('.pair-nav [aria-expanded=true]')
  assert.ok(distance(last, await pin('五四广场')) <= 1.5, 'preview should restore the previous view')
  console.log(width, 'px: local pin, pan and preview restore passed')
  await page.close()
}

const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || 'chrome' })
try {
  await check(browser, 1366, 830)
  await check(browser, 390, 844)
} finally {
  await browser.close()
}
