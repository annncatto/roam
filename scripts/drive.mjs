// URL=http://127.0.0.1:4207/ node scripts/drive.mjs
import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const url = process.env.URL || 'http://127.0.0.1:4207/'
const origin = new URL(url).origin
const started = Date.parse('2025-05-01T09:00:00Z')
const old = {
  id: 'legacy-drive',
  city: { name: '青岛', en: 'Qingdao', country: '中国', code: 'CN', lat: 36.065, lon: 120.38, zoom: 12 },
  start: '2025-05-01',
  end: '2025-05-03',
  day: 0,
  hotels: [],
  arrival: null,
  departure: null,
  days: [
    [{ id: 'park', name: '五四广场', lat: 36.061, lon: 120.38, kind: 'spot', note: '旧日程' }],
    [],
    [],
  ],
  tracks: [
    {
      day: 0,
      started,
      ended: null,
      meters: 180,
      segments: [
        [
          [36.061, 120.38, started],
          [36.061, 120.381, started + 10000],
        ],
        [
          [36.062, 120.382, started + 200000],
          [36.062, 120.383, started + 210000],
        ],
      ],
      marks: [{ lat: 36.061, lon: 120.381, at: started + 10000, name: '观景台', note: '沿途留影' }],
    },
    {
      day: 1,
      started: started + 86400000,
      ended: started + 86400000,
      meters: 0,
      segments: [],
      marks: [{ lat: 36.062, lon: 120.38, at: started + 86400000, name: '第二天', note: '手动标记' }],
    },
  ],
}
const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || 'chrome' })
async function check(mobile) {
  const context = await browser.newContext({
    viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 },
    isMobile: mobile,
    hasTouch: mobile,
    deviceScaleFactor: mobile ? 2 : 1,
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
  })
  // Use local fixtures even when the basemap provider is unavailable.
  await context.route(/^https?:/, (route) => {
    const target = new URL(route.request().url())
    if (target.origin === origin) return route.continue()
    if (target.hostname !== 'tiles.openfreemap.org') return route.abort()
    const headers = { 'Access-Control-Allow-Origin': '*' }
    if (target.pathname === '/planet')
      return route.fulfill({ headers, json: { tiles: [target.origin + '/empty/{z}/{x}/{y}.pbf'] } })
    return route.fulfill({ headers, body: Buffer.alloc(0), contentType: 'application/x-protobuf' })
  })
  // Detect attempted location access even when the application catches the error.
  await context.addInitScript(() => {
    Object.defineProperty(navigator, 'geolocation', {
      get() {
        sessionStorage.setItem('location-access', 'attempted')
        throw new Error('Unexpected geolocation request')
      },
    })
  })
  const page = await context.newPage()
  page.setDefaultTimeout(12000)
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  const activate = (selector) => (mobile ? page.tap(selector) : page.click(selector))
  const act = (key) => activate('#planner [data-act="' + key + '"]:visible')
  const drive = (key) => activate('#drive [data-drive="' + key + '"]')
  const trips = () => page.evaluate(() => JSON.parse(localStorage.getItem('roam.trips.v1') || '[]'))
  const read = async () => (await trips()).find((t) => t.id === old.id)
  const lines = page.locator('#map path.track-line')
  const flags = page.locator('#map .track-flag')
  const open = async () => {
    await act('drive')
    await page.locator('#drive').waitFor()
    await flags.first().waitFor()
    await page.locator('#map:not(.gliding)').waitFor()
    assert.equal(await page.locator('[data-drive=record],[data-drive=follow],.track-fix').count(), 0)
  }
  const savedTrip = async () => {
    await page.reload({ waitUntil: 'domcontentloaded' })
    await activate('.trips')
    await activate('#modal .choice[data-i="0"]')
    await page.locator('.daybar').waitFor()
  }
  const noHistory = async () => {
    assert.equal(await page.locator('#planner [data-act=drive]:visible').count(), 0)
    assert.equal(await page.locator('#drive').count(), 0)
  }
  const saveMark = async (name, note) => {
    await page.fill('#modal input[name=name]', name)
    await page.fill('#modal textarea', note)
    await activate('#modal .primary')
    await page.locator('#modal[open]').waitFor({ state: 'hidden' })
  }
  try {
    await page.goto(url, { waitUntil: 'domcontentloaded' })
    await page.fill('#destination input', '青岛')
    await page.keyboard.press('Enter')
    await page.locator('.cal-root').waitFor()
    await noHistory()
    for (let i = 0; i < 3; i++) await act('next')
    await page.locator('.daybar').waitFor()
    await noHistory()
    assert.equal((await trips())[0]?.tracks?.length || 0, 0)

    // Seed only this isolated browser context. Never normalize an unfinished
    // recording or connect the gap between its two segments on opening.
    await page.evaluate((trip) => localStorage.setItem('roam.trips.v1', JSON.stringify([trip])), old)
    await savedTrip()
    await open()
    await lines.nth(1).waitFor({ state: 'attached' })
    assert.equal(await lines.count(), 2)
    assert.equal(await lines.first().getAttribute('stroke'), '#ff0025')
    assert.equal(await flags.count(), 1)
    assert.deepEqual(await read(), old)
    await activate('#map .track-flag')
    assert.equal(await page.inputValue('#modal input[name=name]'), '观景台')
    assert.equal(await page.inputValue('#modal textarea'), '沿途留影')
    await activate('#modal [data-act=close]')
    await drive('history')
    await activate('#modal [data-pin="0,0"]')
    await saveMark('海边停靠', '傍晚再来看')
    const edited = structuredClone(old)
    Object.assign(edited.tracks[0].marks[0], { name: '海边停靠', note: '傍晚再来看' })
    assert.deepEqual(await read(), edited)

    // Dismissing a new marker must not create an empty history entry.
    const { width, height } = page.viewportSize()
    for (const commit of [false, true]) {
      await drive('mark')
      const x = Math.round(width * 0.65),
        y = Math.round(height * 0.33)
      if (mobile) await page.touchscreen.tap(x, y)
      else await page.mouse.click(x, y)
      await page.locator('#modal input[name=name]').waitFor()
      if (commit) await saveMark('旧码头', '手工补记')
      else {
        await activate('#modal [data-act=close]')
        assert.deepEqual(await read(), edited)
      }
    }
    assert.equal(await flags.count(), 2)
    const saved = await read()
    assert.deepEqual(saved.tracks.slice(0, 2), edited.tracks)
    assert.equal(saved.tracks.length, 3)
    const manual = saved.tracks.at(-1)
    assert.equal(manual.day, 0)
    assert.equal(manual.started, manual.ended)
    assert.equal(manual.meters, 0)
    assert.deepEqual(manual.segments, [])
    assert.equal(manual.marks[0].name, '旧码头')
    assert.equal(manual.marks[0].note, '手工补记')
    assert.ok(Number.isFinite(manual.marks[0].lat) && Number.isFinite(manual.marks[0].lon))
    await drive('history')
    await activate('#modal [data-pin="1,0"]')
    await activate('#modal .drive-note .remove')
    assert.deepEqual(await read(), edited)
    await activate('#toast button')
    assert.deepEqual(await read(), saved)
    await act('home')
    await act('day-1')
    await open()
    assert.equal(await lines.count(), 0)
    assert.equal(await flags.count(), 1)
    assert.equal(await flags.first().getAttribute('aria-label'), '第二天')
    await act('home')
    await act('day-2')
    await noHistory()
    await act('day-0')
    await savedTrip()
    await open()
    assert.equal(await flags.count(), 2)
    assert.deepEqual(await read(), saved)
    assert.equal(await page.evaluate(() => sessionStorage.getItem('location-access')), null)
    assert.deepEqual(errors, [])
    console.log(
      mobile ? 'mobile' : 'desktop',
      'history and manual markers passed without location access',
    )
  } finally {
    await context.close()
  }
}
try {
  await check(false)
  await check(true)
} finally {
  await browser.close()
}
