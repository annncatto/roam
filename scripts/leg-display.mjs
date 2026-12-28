// URL=http://127.0.0.1:4207/ node scripts/leg-display.mjs
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { chromium } from 'playwright'

const url = new URL(process.env.URL || 'http://127.0.0.1:4207/')
const places = JSON.parse(readFileSync(new URL('../public/places/catalog.json', import.meta.url)))[
  'CN青岛'
]
// Actual IDs select the reverse walk, metro line 3 and a driving route from the local snapshot.
const ids = ['station', 'pier', 'wusi', 'taiping_coast']
const modes = ['walk', 'metro', 'car']
const stops = ids.map((id, i) => {
  const [name, lat, lon, kind] = places.find((row) => row[5] === id)
  const stop = { id, name, lat, lon, kind }
  if (i) Object.assign(stop, { from: ids[i - 1], mode: modes[i - 1] })
  return stop
})
const trip = {
  id: 'leg-display',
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
  end: '2028-05-02',
  arrival: null,
  departure: null,
  hotels: [],
  day: 0,
  days: [stops],
}

// Empty vector tiles provide no street geometry. Only the bundled Qingdao data can draw the legs.
async function localOnly(route) {
  const target = new URL(route.request().url())
  if (target.origin === url.origin) return route.continue()
  if (target.hostname === 'tiles.openfreemap.org') {
    const headers = { 'Access-Control-Allow-Origin': '*' }
    if (target.pathname === '/planet')
      return route.fulfill({ headers, json: { tiles: [target.origin + '/empty/{z}/{x}/{y}.pbf'] } })
    return route.fulfill({ headers, body: Buffer.alloc(0), contentType: 'application/x-protobuf' })
  }
  return route.abort()
}

async function check(browser, mobile) {
  const context = await browser.newContext({
    viewport: mobile ? { width: 390, height: 844 } : { width: 1366, height: 830 },
    hasTouch: mobile,
    isMobile: mobile,
    reducedMotion: 'reduce',
    permissions: [],
    serviceWorkers: 'block',
  })
  const page = await context.newPage()
  const errors = [],
    locationCalls = []
  page.setDefaultTimeout(10000)
  page.on('pageerror', (error) => errors.push(error.message))
  await context.route(/^https?:/, localOnly)
  await page.exposeFunction('reportLocationCall', (method) => locationCalls.push(method))
  await page.addInitScript(() => {
    for (const method of ['getCurrentPosition', 'watchPosition']) {
      const original = Geolocation.prototype[method]
      Geolocation.prototype[method] = function (...args) {
        window.reportLocationCall(method)
        return original.apply(this, args)
      }
    }
  })
  const activate = (selector) => (mobile ? page.tap(selector) : page.click(selector))
  const road = '#map .leaflet-overlay-pane svg path.leg-road'
  const nav = '.pair-nav [aria-expanded=true]'
  async function open() {
    const permission = await page.evaluate(
      async () => (await navigator.permissions.query({ name: 'geolocation' })).state,
    )
    assert.equal(permission, 'denied')
    await activate('.trips')
    await activate('#modal .choice[data-i="0"]')
    // The saved metro mode is available only after the local network loads.
    await page.locator('.leg[data-act="leg-2"][aria-label*="3号线"]').waitFor()
  }
  async function overview(indices) {
    await page.locator('.stops').waitFor()
    assert.equal(await page.locator('.leg').count(), stops.length - 1)
    await verifyRoads(indices, '#ff0025')
  }
  async function verifyRoads(indices, stroke) {
    await page.locator('#map:not(.gliding)').waitFor()
    const focus = await page
      .locator('#card')
      .evaluate((card) => getComputedStyle(card).getPropertyValue('--focus').trim().toLowerCase())
    assert.equal(focus, stroke)
    for (const i of indices) await page.locator(`${road}[data-leg="${i}"]`).waitFor()
    const lines = await page.locator(road).evaluateAll((paths) =>
      paths.map((path) => {
        const length = path.getTotalLength()
        const a = path.getPointAtLength(0),
          b = path.getPointAtLength(length)
        return {
          index: Number(path.dataset.leg),
          stroke: path.getAttribute('stroke')?.toLowerCase(),
          length,
          chord: Math.hypot(a.x - b.x, a.y - b.y),
        }
      }),
    )
    assert.deepEqual(lines.map((line) => line.index).sort(), indices)
    for (const line of lines) {
      assert.equal(line.stroke, stroke)
      assert.ok(line.chord > 0 && line.length > line.chord + 0.5, 'expected a bend on leg ' + line.index)
    }
  }
  async function verifyMode(mode, routed) {
    await page.locator(`[data-mode="${mode}"][aria-pressed=true][data-routed="${routed}"]`).waitFor()
    assert.equal(await page.locator('[data-mode][aria-pressed=true]').count(), 1)
    assert.equal(await page.locator('[data-mode][data-routed=true]').count(), Number(routed))
  }
  async function enterPair(i, routed) {
    await activate(`.leg[data-act="leg-${i + 1}"]`)
    await page.locator(nav).waitFor()
    assert.deepEqual(
      await page.locator('.pair-card .stop-detail span').allTextContents(),
      stops.slice(i, i + 2).map((p) => p.name),
    )
    await verifyMode(modes[i], routed)
    await verifyRoads([i], '#2450de')
  }
  async function toggle(i, expected) {
    const routed = expected.includes(i)
    await enterPair(i, !routed)
    await activate(`[data-mode="${modes[i]}"]`)
    await verifyMode(modes[i], routed)
    await verifyRoads(routed ? [i] : [], '#2450de')
    await activate(nav)
    await overview(expected)
  }
  async function dayState() {
    return {
      stops: await page.locator('.stops .stop-detail span').allTextContents(),
      total: await page.locator('.day-estimate').innerText(),
      saved: await page.evaluate(() => JSON.parse(localStorage.getItem('roam.trips.v1'))[0].days[0]),
    }
  }
  async function previewAcrossStops() {
    const before = await dayState()
    assert.deepEqual(
      before.stops,
      stops.map((p) => p.name),
    )
    assert.match(before.total, /\d+\.\d km/)
    await enterPair(0, true)
    await activate('.pair-card [data-act=endpoint-1]')
    await activate('#modal [data-endpoint="2"]')
    await page.locator('.pair-card [data-act=endpoint-2]').waitFor()
    assert.deepEqual(await page.locator('.pair-card .stop-detail span').allTextContents(), [
      stops[0].name,
      stops[2].name,
    ])
    assert.match(await page.locator('.leg-info').innerText(), /3号线/)
    // Choose the real line 3 route from Qingdao Station to May Fourth Square.
    // Even an explicit mode choice on a nonadjacent pair should stay temporary.
    await verifyMode('metro', false)
    await activate('[data-mode=metro]')
    await verifyMode('metro', true)
    await verifyRoads([0], '#2450de')
    await activate(nav)
    await overview([0, 1])
    assert.deepEqual(await dayState(), before)
  }

  try {
    await page.goto(url.href)
    // Seed once. Reloading must read the actual saved preferences.
    await page.evaluate((trip) => localStorage.setItem('roam.trips.v1', JSON.stringify([trip])), trip)
    await open()
    await overview([])
    // Previewing a pair alone must leave the overview unchanged.
    await enterPair(0, false)
    await activate(nav)
    await overview([])
    await toggle(0, [0])
    await toggle(1, [0, 1])
    await page.reload()
    await open()
    await overview([0, 1])
    await activate('[data-act=find-spot]')
    await page.locator('.find input[type=search]').waitFor()
    await verifyRoads([0, 1], '#2450de')
    await activate('.find [data-act=back]')
    await overview([0, 1])
    await previewAcrossStops()
    await toggle(0, [1])
    await toggle(2, [1, 2])
    await toggle(1, [2])
    await toggle(2, [])
    await page.reload()
    await open()
    await overview([])
    assert.deepEqual(locationCalls, [])
    assert.deepEqual(errors, [])
    console.log(
      mobile ? 'mobile' : 'desktop',
      'walk, metro and car display preferences passed without GPS',
    )
  } catch (error) {
    console.error(mobile ? 'mobile' : 'desktop', { errors, locationCalls })
    throw error
  } finally {
    await context.close()
  }
}

const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || 'chrome' })
try {
  await check(browser, false)
  await check(browser, true)
} finally {
  await browser.close()
}
