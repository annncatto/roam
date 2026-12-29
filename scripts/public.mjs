// URL=http://127.0.0.1:4191/ node scripts/public.mjs
import assert from 'node:assert/strict'
import { gunzipSync } from 'node:zlib'
import { chromium } from 'playwright'
import { collectRoutes } from '../scripts/build-routes.mjs'
import { publication } from '../src/public-routes.js'

const url = new URL(process.env.URL || 'http://127.0.0.1:4191/')
const index = new URL('./routes/index.json', url)
const github = 'https://github.com/annncatto/yaoye/issues'
const original = {
  id: 'same-trip-id',
  city: { name: '青岛', en: 'Qingdao', country: '中国', code: 'CN', lat: 36.065, lon: 120.38, zoom: 12 },
  start: '2028-10-05',
  end: '2028-10-05',
  arrival: null,
  departure: null,
  hotels: [],
  day: 0,
  days: [[{ name: '五四广场', lat: 36.061, lon: 120.38, kind: 'spot', id: 'wusi', note: '日出' }]],
  tracks: [
    {
      day: 0,
      started: 1000,
      ended: 3000,
      segments: [
        [
          [36.061, 120.38, 1000],
          [36.061, 120.3802, 3000],
        ],
      ],
      marks: [{ name: '日出', lat: 36.061, lon: 120.38, at: 1800, note: '拍照' }],
      meters: 18,
    },
  ],
}
const second = {
  ...original,
  days: [[{ name: '栈桥', lat: 36.06, lon: 120.32, kind: 'spot', id: 'pier', note: '日落' }]],
}
// Both publications intentionally carry the same trip ID as the unrelated local original.
async function item(number, author, trip) {
  const { title, body } = await publication(trip)
  return { number, author, title, body }
}
const items = [await item(123, 'daybreak', original), await item(124, 'sunset', second)]
const errors = []
const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || 'chrome' })

async function device(mobile) {
  const context = await browser.newContext({
    viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 },
    isMobile: mobile,
    hasTouch: mobile,
    deviceScaleFactor: mobile ? 2 : 1,
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
  })
  const requests = []
  let offline
  const isIndex = (request) => {
    const target = new URL(request.url())
    return target.origin === index.origin && target.pathname === index.pathname
  }
  // Block external navigation and requests from all tabs, including the publication form.
  await context.route('**/*', async (route) => {
    const request = route.request()
    const target = new URL(request.url())
    if (/(^|\.)github\.com$/i.test(target.hostname)) {
      errors.push('Unexpected GitHub request: ' + request.method() + ' ' + target.pathname)
      return route.abort()
    }
    if (isIndex(request)) {
      if (request.method() !== 'GET' || request.headers().authorization) {
        errors.push('Expected a public, read-only static index')
        return route.abort()
      }
      if (offline) {
        await offline.promise
        return route.abort('internetdisconnected')
      }
      requests.push(target.pathname)
      return route.fulfill({ json: { items } })
    }
    return target.origin === url.origin ? route.continue() : route.abort()
  })
  const page = await context.newPage()
  page.setDefaultTimeout(12000)
  page.on('pageerror', (error) => errors.push(error.message))
  const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('roam.trips.v1') || '[]'))
  const modal = page.locator('#modal')
  const action = (key) => modal.locator('[data-act="' + key + '"]')

  const publicCard = (number) => modal.locator('.choice[data-issue="' + number + '"]')
  const localCards = modal.locator('.choice:not([data-issue])')
  async function seed(trip) {
    await page.goto(url.href, { waitUntil: 'domcontentloaded' })
    await page.evaluate((trip) => localStorage.setItem('roam.trips.v1', JSON.stringify([trip])), trip)
  }
  async function home() {
    await page.click('#planner [data-act=home]')
    await page.locator('.trips').waitFor()
  }
  async function offlineFirst() {
    // Hold the request open to distinguish immediate local rendering from an error fallback.
    offline = Promise.withResolvers()
    try {
      await seed(original)
      await Promise.all([page.waitForRequest(isIndex), page.click('.trips')])
      await localCards.first().waitFor()
      assert.equal(await localCards.count(), 1)
      assert.ok(await action('backup').isEnabled())
      const failure = page.waitForEvent('requestfailed', { predicate: isIndex })
      offline.resolve()
      await failure
      await modal.locator('.archive-state button').waitFor()
      await localCards.first().click()
      await page.locator('#planner .stop-detail').filter({ hasText: '五四广场' }).waitFor()
      assert.deepEqual(await saved(), [original])
      await home()
    } finally {
      offline.resolve()
      offline = null
    }
  }

  async function preview(trip, paste = false, fallback = false) {
    await seed(trip)
    await page.evaluate((fallback) => {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: {
          writeText: async (text) => {
            if (fallback) throw new Error()
            window.copiedRoute = text
          },
        },
      })
    }, fallback)
    await page.click('.trips')
    await action('publish-0').click()
    const link = modal.locator('[data-act=submit]')
    await link.waitFor()
    if ((await link.evaluate((element) => element.tagName)) === 'BUTTON') {
      // Intercept the guest flow, including cases where the preview is configured for production.
      const endpoint = /^https:\/\/[a-z0-9-]+\.supabase\.co\/rest\/v1\/rpc\/submit_yaoye_route$/
      let attempts = 0
      await page.route(endpoint, async (route) => {
        const request = route.request()
        assert.equal(request.method(), 'POST')
        const { route: draft } = request.postDataJSON()
        assert.equal(draft.id, 'guest')
        assert.equal(draft.source, undefined)
        assert.deepEqual(draft.days, trip.days)
        attempts++
        if (attempts === 1) return route.fulfill({ status: 429, json: {} })
        return route.fulfill({ json: true })
      })
      try {
        await link.click()
        await modal.getByText('投稿较多，请稍后再试').waitFor()
        await link.click()
        await action('done').waitFor()
        assert.equal(attempts, 2)
        assert.deepEqual(await saved(), [trip])
        await action('done').click()
      } finally {
        await page.unroute(endpoint)
      }
      return
    }
    if (paste) assert.equal(await link.getAttribute('href'), null)
    await action('copy-body').click()
    const field = modal.locator('textarea')
    if (fallback) {
      await field.waitFor()
      assert.equal(
        await field.evaluate((t) => t.selectionEnd - t.selectionStart),
        (await field.inputValue()).length,
      )
      if (paste) assert.equal(await link.getAttribute('href'), null)
      await field.dispatchEvent('copy')
    } else {
      await modal.getByText('已复制').waitFor()
      assert.equal(await page.evaluate(() => window.copiedRoute), await field.inputValue())
    }
    const form = new URL(await link.getAttribute('href'))
    assert.equal(form.origin + form.pathname, github + '/new')
    assert.equal(form.searchParams.get('title'), items[0].title)
    let body = form.searchParams.get('body')
    if (paste) {
      assert.deepEqual([...form.searchParams.keys()], ['title'])
      await action('copy-body').waitFor()
      body = await modal.locator('textarea').inputValue()
    } else {
      assert.ok(form.href.length <= 2000)
      items[0].body = body
    }
    const posted = {
      state: 'open',
      number: 3,
      user: { login: 'guest' },
      title: form.searchParams.get('title'),
      body,
    }
    const snapshot = await collectRoutes({ request: async () => Response.json([posted]) })
    assert.equal(snapshot.items.length, 1)
    assert.equal(snapshot.previews[0].stops, trip.days.flat().length)
    const payload = body?.match(/<!-- yaoye-route:v1:(\S+) -->/)?.[1]
    assert.ok(payload)
    const published = JSON.parse(gunzipSync(Buffer.from(payload, 'base64')).toString())
    assert.deepEqual(published.days, trip.days)
    assert.deepEqual(await saved(), [trip])
    await page.keyboard.press('Escape')
    await modal.waitFor({ state: 'hidden' })
  }

  async function archive() {
    const local = await saved()
    await page.click('.trips')
    const copied = new Set(local.map((t) => t.source?.number))
    // Check deduplication after the remaining public cards have appeared.
    for (const { number } of items) if (!copied.has(number)) await publicCard(number).waitFor()
    for (const { number, author } of items) {
      if (copied.has(number))
        await action('source-' + number)
          .first()
          .waitFor()
      assert.equal(await publicCard(number).count(), copied.has(number) ? 0 : 1)
      assert.ok((await modal.textContent()).includes(author))
    }
    assert.equal(await modal.locator('.heading [data-act=public]').count(), 0)
    assert.equal(await localCards.count(), local.length)
    assert.equal(await modal.locator('[data-act^="publish-"]').count(), local.length)
    assert.equal(await modal.locator('[data-act^="delete-"]').count(), local.length)
    assert.deepEqual(await saved(), local)
  }

  async function verifyDetail(issue, existing) {
    await action('copy-route').waitFor()
    assert.equal(await action('open-route').count(), Number(existing))
    assert.ok((await modal.textContent()).includes(issue.author))
    const direct = new URL(await modal.locator('input[aria-label=路线链接]').inputValue())
    assert.equal(direct.searchParams.get('route'), String(issue.number))
    assert.equal(direct.origin + direct.pathname, url.origin + url.pathname)
    return direct
  }

  async function detail(issue) {
    await archive()
    const existing = (await saved()).some((t) => t.source?.number === issue.number)
    if (existing)
      await action('source-' + issue.number)
        .first()
        .click()
    else await publicCard(issue.number).click()
    return verifyDetail(issue, existing)
  }

  async function copy(issue, source) {
    const before = await saved()
    await action('copy-route').click()
    await page.locator('#planner .stop-detail').filter({ hasText: source.days[0][0].name }).waitFor()
    const now = await saved()
    assert.equal(now.length, before.length + 1)
    const trip = now.find((t) => !before.some((prev) => prev.id === t.id))
    assert.deepEqual(trip.source, { number: issue.number, author: issue.author })
    assert.notEqual(trip.id, source.id)
    assert.equal(trip.days[0][0].note, source.days[0][0].note)
    assert.deepEqual(trip.tracks[0].marks, source.tracks[0].marks)
    assert.deepEqual(trip.tracks[0].segments, source.tracks[0].segments)
    for (const prev of before)
      assert.deepEqual(
        now.find((t) => t.id === prev.id),
        prev,
      )
    await home()
    return trip
  }
  return { page, requests, saved, action, offlineFirst, preview, detail, verifyDetail, copy, home }
}

try {
  const desktop = await device(false)
  await desktop.offlineFirst()
  const large = structuredClone(original)
  large.days[0][0].note = Array.from({ length: 450 }, (_, i) => Math.sin(i).toFixed(5)).join(' ')
  await desktop.preview(large, true)
  await desktop.preview(large, true, true)
  await desktop.preview(original)
  await desktop.detail(items[0])
  assert.ok(desktop.requests.includes(index.pathname))
  const first = await desktop.copy(items[0], original)
  const direct = await desktop.detail(items[1])
  const other = await desktop.copy(items[1], second)
  assert.equal(new Set([original.id, first.id, other.id]).size, 3)

  // Open the deduplicated source and edit only the local copy.
  await desktop.detail(items[0])
  await desktop.action('open-route').click()
  await desktop.page.locator('#planner .stop-detail').filter({ hasText: '五四广场' }).click()
  await desktop.page.fill('#modal textarea', '仅本地修改')
  await desktop.page.click('#modal .primary')
  await desktop.home()
  const edited = await desktop.saved()
  assert.equal(edited.length, 3)
  assert.equal(edited.find((t) => t.id === first.id).days[0][0].note, '仅本地修改')
  assert.deepEqual(
    edited.find((t) => t.id === other.id),
    other,
  )
  assert.deepEqual(
    edited.find((t) => t.id === original.id),
    original,
  )

  // Another copy of the same issue receives the published note and a separate ID.
  await desktop.detail(items[0])
  const again = await desktop.copy(items[0], original)
  assert.notEqual(again.id, first.id)
  const desktopTrips = await desktop.saved()

  const phone = await device(true)
  await phone.page.goto(direct.href, { waitUntil: 'domcontentloaded' })
  await phone.verifyDetail(items[1], false)
  assert.ok(phone.requests.includes(index.pathname))
  assert.deepEqual(await phone.saved(), [])
  const duplicate = await phone.copy(items[1], second)
  assert.notEqual(duplicate.id, other.id)
  await phone.detail(items[1])
  assert.deepEqual(await desktop.saved(), desktopTrips)
  await phone.preview(original, false, true)
  await phone.preview(large, true)
  assert.deepEqual(errors, [])
  console.log(
    'Static routes passed: local-first, publication, two authors, isolated copies and mobile deep link',
  )
} catch (error) {
  if (errors.length) console.error(errors)
  throw error
} finally {
  await browser.close()
}
