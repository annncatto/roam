// URL=http://127.0.0.1:4191/ node scripts/public.mjs
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { publication } from '../src/public-routes.js'

const url = new URL(process.env.URL || 'http://127.0.0.1:4191/')
const api = '/repos/annncatto/roam/issues'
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
const issues = [
  { number: 123, user: { login: 'daybreak' }, state: 'open', ...(await publication(original)) },
  { number: 124, user: { login: 'sunset' }, state: 'open', ...(await publication(second)) },
]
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
  // Intercept the entire context, including any new tab. No GitHub form or API
  // is ever reached. Only the local preview and synthetic Issue reads are allowed.
  await context.route('**/*', (route) => {
    const request = route.request()
    const target = new URL(request.url())
    if (target.hostname === 'api.github.com' || target.hostname === 'github.com') {
      const headers = { 'Access-Control-Allow-Origin': '*' }
      const issue = issues.find((item) => target.pathname === api + '/' + item.number)
      if (
        target.hostname === 'api.github.com' &&
        request.method() === 'GET' &&
        !request.headers().authorization &&
        (target.pathname === api || issue)
      ) {
        requests.push(target.pathname)
        return route.fulfill({ headers, json: issue || issues })
      }
      errors.push('Unexpected GitHub request: ' + request.method() + ' ' + target.pathname)
      return route.abort()
    }
    return target.origin === url.origin ? route.continue() : route.abort()
  })
  const page = await context.newPage()
  page.setDefaultTimeout(12000)
  page.on('pageerror', (error) => errors.push(error.message))
  const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('roam.trips.v1') || '[]'))
  const modal = page.locator('#modal')
  const action = (key) => modal.locator('[data-act="' + key + '"]')

  async function preview(trip, paste = false) {
    await page.goto(url.href, { waitUntil: 'domcontentloaded' })
    await page.evaluate((trip) => localStorage.setItem('roam.trips.v1', JSON.stringify([trip])), trip)
    await page.click('.trips')
    await action('publish-0').click()
    const link = modal.locator('a[data-act=submit]')
    await link.waitFor()
    // Inspect the href only. Use the browser's actual preview as the first API fixture.
    const form = new URL(await link.getAttribute('href'))
    assert.equal(form.origin + form.pathname, 'https://github.com/annncatto/roam/issues/new')
    assert.equal(form.searchParams.get('title'), issues[0].title)
    if (paste) {
      assert.deepEqual([...form.searchParams.keys()], ['title'])
      await action('copy-body').waitFor()
      assert.match(await modal.locator('textarea').inputValue(), /<!-- yaoye-route:v1:/)
    } else {
      assert.match(form.searchParams.get('body') || '', /<!-- yaoye-route:v1:/)
      issues[0].body = form.searchParams.get('body')
    }
    assert.deepEqual(await saved(), [trip])
    assert.deepEqual(requests, [])
    await page.keyboard.press('Escape')
    await modal.waitFor({ state: 'hidden' })
  }

  async function detail(issue) {
    await page.click('.trips')
    await action('public').click()
    const rows = modal.locator('.choice')
    await rows.nth(1).waitFor()
    assert.equal(await rows.count(), 2)
    for (const item of issues) assert.ok((await modal.textContent()).includes(item.user.login))
    await rows.filter({ hasText: issue.user.login }).click()
    await action('copy-route').waitFor()
    assert.ok((await modal.textContent()).includes(issue.user.login))
    const direct = new URL(await modal.locator('input[aria-label=路线链接]').inputValue())
    assert.equal(direct.searchParams.get('route'), String(issue.number))
    assert.equal(direct.origin + direct.pathname, url.origin + url.pathname)
    return direct
  }

  async function copy(issue, source) {
    const before = await saved()
    await action('copy-route').click()
    await page.locator('#planner .stop-detail').filter({ hasText: source.days[0][0].name }).waitFor()
    const now = await saved()
    assert.equal(now.length, before.length + 1)
    const trip = now.find((t) => t.source?.number === issue.number)
    assert.deepEqual(trip.source, { number: issue.number, author: issue.user.login })
    assert.notEqual(trip.id, source.id)
    assert.equal(trip.days[0][0].note, source.days[0][0].note)
    assert.deepEqual(trip.tracks[0].marks, source.tracks[0].marks)
    assert.deepEqual(trip.tracks[0].segments, source.tracks[0].segments)
    for (const prev of before)
      assert.deepEqual(
        now.find((t) => t.id === prev.id),
        prev,
      )
    await page.click('#planner [data-act=home]')
    await page.locator('.trips').waitFor()
    return trip
  }
  return { page, requests, saved, action, preview, detail, copy }
}

try {
  const desktop = await device(false)
  const large = structuredClone(original)
  large.days[0][0].note = Array.from({ length: 450 }, (_, i) => Math.sin(i).toFixed(5)).join(' ')
  await desktop.preview(large, true)
  await desktop.preview(original)
  const direct = await desktop.detail(issues[0])
  const first = await desktop.copy(issues[0], original)
  await desktop.detail(issues[1])
  const other = await desktop.copy(issues[1], second)
  assert.equal(new Set([original.id, first.id, other.id]).size, 3)
  await desktop.detail(issues[0])
  await desktop.action('open-route').click()
  await desktop.page.locator('#planner .stop-detail').filter({ hasText: '五四广场' }).waitFor()
  assert.equal((await desktop.saved()).length, 3)
  assert.ok(desktop.requests.includes(api))

  const phone = await device(true)
  await phone.page.goto(direct.href, { waitUntil: 'domcontentloaded' })
  await phone.action('copy-route').waitFor()
  assert.ok(phone.requests.includes(api + '/123'))
  assert.deepEqual(await phone.saved(), [])
  const duplicate = await phone.copy(issues[0], original)
  assert.notEqual(duplicate.id, first.id)
  assert.equal((await desktop.saved()).length, 3)
  assert.deepEqual(errors, [])
  console.log('Public routes passed: preview, two authors, saved copies, reopening and mobile deep link')
} catch (error) {
  if (errors.length) console.error(errors)
  throw error
} finally {
  await browser.close()
}
