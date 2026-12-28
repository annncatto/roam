// URL=http://127.0.0.1:4176/yaoye/ node scripts/local-trip.mjs
import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const url = new URL(process.env.URL || 'http://127.0.0.1:4207/')
assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(url.hostname), 'Use a local preview URL')
const secret = 'LOCAL-ONLY-NOTE'
const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || 'chrome' })
try {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
  })
  context.setDefaultTimeout(8000)
  const errors = []
  context.on('weberror', (event) => errors.push(event.error().message))
  await context.route('**/*', (route) => {
    const request = route.request()
    const target = new URL(request.url())
    if (
      [request.url(), request.postData(), ...Object.values(request.headers())].some((v) =>
        v?.includes(secret),
      )
    )
      errors.push('A request included a private note')
    if (request.method() !== 'GET' || /(^|\.)github\.com$/.test(target.hostname))
      errors.push('Unexpected request: ' + request.method() + ' ' + target.hostname)
    if (errors.length || target.origin !== url.origin) return route.abort()
    // Keep the public archive offline even if the local preview has published routes.
    if (/\/routes\/(home|index)\.json$/.test(target.pathname)) return route.fulfill({ status: 503 })
    return route.continue()
  })
  const saved = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('roam.trips.v1') || '[]'))
  let id
  for (let visit = 0; visit < 3; visit++) {
    const page = await context.newPage()
    await page.goto(url.href)
    if (!visit) {
      assert.deepEqual(await saved(page), [])
      await page.fill('#destination input', '东京')
      await page.keyboard.press('Enter')
      await page.tap('[data-act=next]')
      await page.tap('[data-act=find-arrival]')
      await page.locator('.choices [data-place]').first().tap()
      const [draft] = await saved(page)
      assert.ok(draft.arrival && draft.id, 'Selecting a station should save the draft locally')
      id = draft.id
      await page.tap('[data-act=next]')
      await page.tap('[data-act=next]')
    } else {
      await page.tap('.trips')
      await page.tap('#modal .choice[data-i="0"]')
      assert.equal(await page.locator('[data-act=note-0] small').innerText(), secret + visit)
      assert.equal(await page.locator('[data-act=visit-0]').getAttribute('aria-pressed'), 'true')
    }
    if (visit < 2) {
      await page.tap('[data-act=note-0]')
      await page.fill('#modal textarea', secret + (visit + 1))
      if (!visit) await page.tap('#modal .checkin')
      await page.tap('#modal .primary')
    }
    const trips = await saved(page)
    assert.equal(trips.length, 1)
    assert.equal(trips[0].id, id)
    assert.equal(trips[0].source, undefined)
    await page.close()
    assert.deepEqual(errors, [])
  }
  console.log('Private trip, check-in and revised note survived two page closures')
} finally {
  await browser.close()
}
