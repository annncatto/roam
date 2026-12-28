import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const url = new URL(process.env.URL || 'http://127.0.0.1:4207/')
const station = { id: 'station', name: '青岛站', kind: 'station', lat: 36.06417, lon: 120.3075 }
const hotel = { id: 'hotel', name: '海边酒店', kind: 'hotel', lat: 36.0641, lon: 120.3734 }
const pier = { id: 'pier', name: '栈桥', lat: 36.060636, lon: 120.314611, kind: 'spot' }
const square = { id: 'wusi', name: '五四广场', lat: 36.061588, lon: 120.379761, kind: 'spot' }
const trip = {
  id: 'multi-place',
  city: {
    name: '青岛',
    en: 'Qingdao',
    code: 'CN',
    country: '中国',
    lat: 36.0663,
    lon: 120.355,
    zoom: 12,
  },
  start: '2028-05-02',
  end: '2028-05-03',
  arrival: station,
  departure: null,
  hotels: [hotel],
  day: 0,
  days: [
    [{ ...station, anchor: 'start' }, pier, { ...hotel, anchor: 'end' }],
    [
      { ...hotel, anchor: 'start' },
      { ...square, visited: true, note: '看日落' },
    ],
  ],
}

async function check(browser, mobile) {
  const page = await browser.newPage({
    viewport: mobile ? { width: 390, height: 844 } : { width: 1366, height: 830 },
    isMobile: mobile,
    hasTouch: mobile,
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
  })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(8000)
  await page.route(/^https?:/, (route) => {
    const target = new URL(route.request().url())
    if (target.origin === url.origin) return route.continue()
    if (target.hostname !== 'tiles.openfreemap.org') return route.abort()
    const headers = { 'Access-Control-Allow-Origin': '*' }
    if (target.pathname === '/planet')
      return route.fulfill({ headers, json: { tiles: [target.origin + '/empty/{z}/{x}/{y}.pbf'] } })
    return route.fulfill({ headers, body: Buffer.alloc(0), contentType: 'application/x-protobuf' })
  })
  const click = (selector) => (mobile ? page.tap(selector) : page.click(selector))
  const days = () => page.evaluate(() => JSON.parse(localStorage.getItem('roam.trips.v1'))[0].days)
  const open = async () => {
    await click('.trips')
    await click('#modal .choice[data-i="0"]')
    await page.waitForSelector('.stops')
  }
  // A pin may be inside Leaflet's buffer or behind the floating card.
  const point = async (selector) => {
    const pin = await page.waitForFunction(
      (s) =>
        [...document.querySelectorAll('#map:not(.gliding) ' + s)]
          .find((p) => {
            const { x, y, width, height } = p.getBoundingClientRect()
            return p.contains(document.elementFromPoint(x + width / 2, y + height / 2))
          })
          ?.getAttribute('aria-label'),
      selector,
    )
    await click('.point[aria-label="' + (await pin.jsonValue()) + '"]')
  }
  const choice = (name) => '.choices [data-place]:has(span:text-is("' + name + '"))'
  const search = async (name, select = false) => {
    await page.fill('.find input', name)
    if (select) await click(choice(name))
    await page.waitForSelector(choice(name) + '[aria-pressed=true]')
  }
  await page.goto(url.href, { waitUntil: 'domcontentloaded' })
  await page.evaluate((t) => localStorage.setItem('roam.trips.v1', JSON.stringify([t])), trip)
  await open()
  await point('.point.tiny')
  await page.locator('#modal .primary').filter({ hasText: '加入' }).waitFor()
  await click('#modal [data-act=close]')
  await click('[data-act=fit]')

  await click('[data-act=find-spot]')
  await point('.point:is(.tiny,.named)')
  await click('.point.queued')
  await page.locator('.point.queued').waitFor({ state: 'detached' })
  await search('信号山', true)
  await click('.find [data-act=back]')
  await page.waitForSelector('.stops')
  assert.deepEqual(await days(), trip.days)

  await click('[data-act=find-spot]')
  assert.equal(await page.getAttribute(choice('信号山'), 'aria-pressed'), 'false')
  for (const [name, day] of [
    ['栈桥', 'D01'],
    ['五四广场', 'D02'],
  ]) {
    const row = page.locator(choice(name))
    assert.ok((await row.locator('.place-days').innerText()).includes(day))
    assert.equal(await row.isDisabled(), day === 'D01')
  }
  await search('八大关', true)
  await search('五四广场', true)
  await click('#card .fold')
  await click('#openCard')
  await search('八大关')
  await search('五四广场')
  assert.deepEqual(await days(), trip.days)
  await click('[data-act=add-places]')
  await page.waitForSelector('.stops')
  const [today, tomorrow] = await days()
  assert.deepEqual(
    today.map((p) => p.id),
    ['station', 'pier', 'badaguan', 'wusi', 'hotel'],
  )
  assert.deepEqual(today.at(-1), trip.days[0].at(-1))
  assert.ok(!today[3].visited && !today[3].note)
  assert.deepEqual(tomorrow, trip.days[1])
  await page.reload({ waitUntil: 'domcontentloaded' })
  await open()
  assert.deepEqual(
    await page.locator('.stop-detail strong span').allTextContents(),
    today.map((p) => p.name),
  )
  assert.deepEqual(errors, [])
  console.log(mobile ? 'mobile' : 'desktop', 'multi-place selection passed')
  await page.close()
}

const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || 'chrome' })
try {
  for (const mobile of [false, true]) await check(browser, mobile)
} finally {
  await browser.close()
}
