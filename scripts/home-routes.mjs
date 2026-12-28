// URL=http://127.0.0.1:4207/ node scripts/home-routes.mjs
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { publication } from '../src/public-routes.js'

const url = new URL(process.env.URL || 'http://127.0.0.1:4207/')
assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(url.hostname), 'Use a local preview URL')
const index = new URL('./routes/index.json', url)
const preview = new URL('./routes/home.json', url)
const trip = {
  id: 'shared-id',
  city: { name: '青岛', en: 'Qingdao', code: 'CN', country: '中国', lat: 36.065, lon: 120.38, zoom: 12 },
  start: '2028-05-02',
  end: '2028-05-02',
  day: 0,
  arrival: null,
  departure: null,
  hotels: [],
  days: [
    [
      { id: 'pier', name: '栈桥', kind: 'spot', lat: 36.060636, lon: 120.314611 },
      { id: 'wusi', name: '五四广场', kind: 'spot', lat: 36.061588, lon: 120.379761 },
    ],
  ],
}
const places = trip.days[0]
async function item(number, author, stops) {
  const { title, body } = await publication({ ...trip, days: [stops] })
  return { number, author, title, body }
}
const items = [await item(123, 'daybreak', places), await item(124, 'sunset', [...places].reverse())]
const summaries = items.map(({ number, author }) => ({
  number,
  author,
  city: '青岛',
  days: 1,
  stops: 2,
  start: '2028-05-02',
  path: 'M10 10L34 20',
  dots: [
    [10, 10],
    [34, 20],
  ],
}))
// The desktop has a private trip with the same internal ID. The phone has no saved trips.
const secret = 'LOCAL-ONLY-FIXTURE'
const local = JSON.stringify([
  {
    ...trip,
    city: { ...trip.city, name: secret },
    days: [[{ ...places[0], name: secret, note: secret }]],
  },
])
const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || 'chrome' })

async function check(mobile, state, link) {
  const context = await browser.newContext({
    viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 },
    isMobile: mobile,
    hasTouch: mobile,
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
  })
  const errors = []
  let indexReads = 0
  let allowIndex = false
  const isHome = (r) => new URL(r.url()).pathname === preview.pathname
  await context.route('**/*', (route) => {
    const request = route.request(),
      target = new URL(request.url())
    if (
      target.origin !== url.origin ||
      request.method() !== 'GET' ||
      request.url().includes(secret) ||
      request.headers().authorization
    ) {
      errors.push('Unexpected request ' + request.method() + ' ' + target.pathname)
      return route.abort()
    }
    if (isHome(request)) {
      if (state === 'failure') return route.fulfill({ status: 503, body: 'Unavailable' })
      return route.fulfill({ json: { items: state === 'empty' ? [] : summaries } })
    }
    if (target.pathname === index.pathname) {
      indexReads++
      if (!allowIndex) errors.push('Full route index requested before opening a detail')
      return route.fulfill({ json: { items } })
    }
    return route.continue()
  })
  const page = await context.newPage()
  page.setDefaultTimeout(10000)
  page.on('pageerror', (e) => errors.push(e.message))
  if (!mobile) await page.addInitScript((data) => localStorage.setItem('roam.trips.v1', data), local)
  const random = page.locator('.home-actions #random')
  const home = page.locator('.home-actions #homeRoutes')
  const next = home.locator('[data-act=next-route]')
  const cards = home.locator('button[data-issue]')
  const activate = (button) => (mobile ? button.tap() : button.click())
  async function visibleCard(issue) {
    const card = home.locator('button[data-issue="' + issue.number + '"]')
    await card.waitFor()
    assert.equal(await cards.count(), 1)
    return card
  }
  async function checkLayout() {
    const { width, height } = page.viewportSize()
    await random.locator('span').waitFor()
    const [button, routes] = await Promise.all([random.boundingBox(), home.boundingBox()])
    const gap = routes.y - (button.y + button.height)
    assert.ok(gap >= 0 && gap <= 6, `${width}px: expected 0–6px below random destination, got ${gap}px`)
    for (const box of [button, routes]) {
      assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.width <= width && box.y + box.height <= height)
      if (mobile)
        assert.ok(Math.abs(box.x + box.width / 2 - width / 2) <= 1, 'Expected centered controls')
    }
    if (!mobile) assert.ok(Math.abs(button.x - routes.x) <= 1, 'Expected left-aligned controls')
    for (const control of [random, cards.first(), next]) {
      const reachable = await control.evaluate((el) => {
        const rect = el.getBoundingClientRect()
        return el.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2))
      })
      assert.ok(reachable, `${width}px: blocked control ${control}`)
    }
  }
  async function searchAndReturn(issue) {
    await page.fill('#destination input', '东京')
    await page.locator('.results button').first().waitFor()
    await Promise.all([random.waitFor({ state: 'hidden' }), home.waitFor({ state: 'hidden' })])
    await page.keyboard.press('Escape')
    await page.locator('.results').waitFor({ state: 'hidden' })
    await visibleCard(issue)
    await checkLayout()
  }
  const unchanged = async () => {
    assert.equal(await page.evaluate(() => localStorage.getItem('roam.trips.v1')), mobile ? null : local)
    assert.equal(
      await home.evaluateAll((els, s) => els.some((el) => el.innerHTML.includes(s)), secret),
      false,
    )
    assert.deepEqual(errors, [])
  }
  async function detail(issue) {
    const panel = page.locator('#modal .route-detail')
    await panel.locator('[data-act=copy-route]').waitFor()
    const text = await panel.textContent()
    assert.ok(text.includes(issue.author) && !text.includes(secret))
    const route = await panel.locator('.route-stages').textContent()
    assert.match(route, issue.number === 123 ? /栈桥.*五四广场/ : /五四广场.*栈桥/)
    const share = new URL(await panel.locator('input[aria-label=路线链接]').inputValue())
    assert.equal(share.origin + share.pathname, url.origin + url.pathname)
    assert.equal(share.searchParams.get('route'), String(issue.number))
    await unchanged()
    await page.click('#modal [data-act=close]')
    await page.locator('#modal[open]').waitFor({ state: 'hidden' })
    return share.href
  }
  try {
    const loaded = page.waitForResponse(isHome)
    await page.goto(url.href, { waitUntil: 'domcontentloaded' })
    await (await loaded).finished()
    if (state !== 'public') {
      await unchanged()
      assert.equal(await cards.count(), 0)
      await page.fill('#destination input', '东京')
      await page.locator('.results button').first().waitFor()
      assert.equal(await cards.count(), 0)
    } else {
      const first = await visibleCard(items[0])
      const peek = first.locator('.route-peek')
      assert.equal(await peek.isVisible(), false)
      await checkLayout()
      if (mobile) {
        await page.setViewportSize({ width: 320, height: 568 })
        const city = first.locator('.route-city')
        assert.equal(await city.evaluate((el) => el.scrollWidth <= el.clientWidth), true)
        await checkLayout()
        await searchAndReturn(items[0])
        await page.setViewportSize({ width: 390, height: 844 })
      } else {
        await first.hover()
        await peek.waitFor()
        assert.match(await peek.textContent(), /daybreak/)
        await page.mouse.move(1, 1)
        await peek.waitFor({ state: 'hidden' })
        await page.keyboard.press('Tab')
        await first.focus()
        await peek.waitFor()
      }
      await unchanged()
      // Paging alone uses only the lightweight summaries.
      await activate(next)
      await visibleCard(items[1])
      await searchAndReturn(items[1])
      assert.equal(indexReads, 0)
      for (const issue of [items[1], items[0]]) {
        const card = await visibleCard(issue)
        allowIndex = true
        await activate(card)
        const direct = await detail(issue)
        allowIndex = false
        assert.ok(indexReads > 0)
        await visibleCard(issue)
        if (issue.number === 123 && !mobile) link = direct
        if (issue.number === 124) await activate(next)
      }
      if (mobile) {
        allowIndex = true
        await page.goto(link, { waitUntil: 'domcontentloaded' })
        await detail(items[0])
      }
    }
    await unchanged()
    console.log(mobile ? 'mobile' : 'desktop', state, 'home preview passed')
    return link
  } finally {
    await context.close()
  }
}
try {
  const direct = await check(false, 'public')
  await check(true, 'public', direct)
  for (const mobile of [false, true]) {
    await check(mobile, 'empty')
    await check(mobile, 'failure')
  }
} finally {
  await browser.close()
}
