import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const url = new URL(process.env.URL || 'http://127.0.0.1:4173/')
assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
const trip = {
  id: 'forecast',
  city: { name: '上海', en: 'Shanghai', lat: 31.23, lon: 121.476, zoom: 12, code: 'CN' },
  start: '2028-02-28',
  end: '2028-03-02',
  day: 0,
  hotels: [],
  days: Array.from({ length: 4 }, () => [
    { id: '1', name: '新天地', lat: 31.218, lon: 121.477 },
    { id: '2', name: '上海博物馆人民广场馆南门入口', lat: 31.23, lon: 121.475 },
  ]),
}
const weather = {
  timezone: 'Asia/Shanghai',
  daily: {
    time: ['2028-02-28', '2028-02-29', '2028-03-01'],
    weather_code: [0, 61, 3],
    temperature_2m_min: [2, 3, 8],
    temperature_2m_max: [13, 11, 16],
    precipitation_probability_max: [0, 75, null],
  },
}

const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || 'chrome' })
try {
  const page = await browser.newPage({
    viewport: { width: 320, height: 568 },
    deviceScaleFactor: 2,
    hasTouch: true,
    isMobile: true,
    timezoneId: 'America/Los_Angeles',
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
  })
  page.setDefaultTimeout(8000)
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  let count = 0
  const ready = Promise.withResolvers()
  await page.route('**/*', async (route) => {
    const request = new URL(route.request().url())
    if (request.origin === url.origin) return route.continue()
    if (request.hostname !== 'api.open-meteo.com' || request.pathname !== '/v1/forecast')
      return route.abort()
    count++
    await ready.promise
    if (count > 2) return route.abort()
    return route.fulfill({ json: weather })
  })
  await page.clock.setFixedTime(new Date('2028-02-27T22:45Z'))
  const time = async (date) => {
    await page.clock.setFixedTime(new Date(date))
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  }
  const open = async () => {
    await page.tap('.trips')
    await page.tap('dialog [data-i="0"]')
    await page.waitForSelector('.days')
  }
  await page.goto(url.href)
  await page.evaluate((t) => localStorage.setItem('roam.trips.v1', JSON.stringify([t])), trip)
  assert.equal(count, 0)
  await open()
  const button = page.locator('.forecast')
  await page.tap('[data-act=day-1]')
  await page.tap('[data-act=leg-1]')
  assert.equal(count, 1)
  await page.evaluate(() => document.fonts.ready)
  const tab = page.locator('.days .active')
  const position = await tab.boundingBox()
  ready.resolve()
  await button.waitFor()
  assert.deepEqual(await tab.boundingBox(), position)
  assert.equal(await button.innerText(), '11°')
  assert.equal(await page.locator('.stop-scene').getAttribute('data-scene'), 'museum')
  const sun = page.locator('.sun-disc')
  const dawn = await sun.boundingBox()
  await button.tap()
  const detail = page.locator('dialog .daily-weather')
  assert.match(await detail.innerText(), /2028\.02\.29[\s\S]*3°[\s\S]*11°[\s\S]*雨 · 降水概率 75%/)
  await page.tap('dialog [data-act=close]')
  await page.tap('[data-act=home]')
  await page.reload()
  await open()
  await button.waitFor()
  assert.equal(count, 1, 'weather cached across reload')
  await page.tap('[data-act=leg-1]')
  await time('2028-02-28T04:00Z')
  await button.waitFor()
  assert.equal(count, 2, 'expired weather refreshed')
  const noon = await sun.boundingBox()
  const area = await page.locator('.stop-scene').boundingBox()
  assert.ok(
    noon.x > dawn.x && noon.y < dawn.y && noon.y >= area.y && noon.x + noon.width <= area.x + area.width,
  )
  const cycle = page.getByRole('button', { name: '预览一天的日照' })
  const tripBefore = await page.evaluate(() => localStorage.getItem('roam.trips.v1'))
  await cycle.tap()
  assert.equal(await cycle.getAttribute('aria-pressed'), 'true')
  await cycle.tap()
  assert.equal(await cycle.getAttribute('aria-pressed'), 'false')
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await cycle.tap()
  const waitForSun = (from, to, visible = true) =>
    page.waitForFunction(
      ([from, to, visible]) => {
        const sky = document.querySelector('.stop-scene').style
        const progress = parseFloat(sky.getPropertyValue('--phase'))
        const opacity = parseFloat(sky.getPropertyValue('--disc'))
        return progress >= from && progress <= to && (visible ? opacity > 0.95 : opacity < 0.05)
      },
      [from, to, visible],
    )
  await waitForSun(0.01, 0.08)
  const morning = await sun.boundingBox()
  await waitForSun(0.49, 0.55)
  const midday = await sun.boundingBox()
  await waitForSun(0.97, 1)
  const evening = await sun.boundingBox()
  assert.ok(evening.x - morning.x > area.width * 0.25)
  assert.ok(midday.y + 10 < Math.min(morning.y, evening.y))
  await waitForSun(1, 1, false)
  await page.waitForSelector('.sun-cycle[aria-pressed="false"]')
  assert.deepEqual(await sun.boundingBox(), noon)
  assert.equal(await page.evaluate(() => localStorage.getItem('roam.trips.v1')), tripBefore)
  assert.equal(count, 2)
  await cycle.tap()
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.tap('[data-act=day-2]')
  assert.equal(await cycle.getAttribute('aria-pressed'), 'false')
  assert.equal(await button.innerText(), '16°')
  assert.doesNotMatch(await button.getAttribute('title'), /降水/)
  await page.tap('[data-act=day-3]')
  assert.equal(await button.isVisible(), false)
  await page.tap('[data-act=day-0]')
  assert.equal(await button.innerText(), '13°')
  await time('2028-02-28T13:00Z')
  await page.waitForSelector('.forecast[hidden]', { state: 'attached' })
  assert.equal(count, 3)
  assert.equal(await sun.evaluate((el) => getComputedStyle(el).opacity), '0')
  assert.equal(await page.locator('.night-disc').evaluate((el) => getComputedStyle(el).opacity), '1')
  const nightPalette = () =>
    page.locator('.stop-scene').evaluate((scene) => {
      const context = document.createElement('canvas').getContext('2d')
      context.fillStyle = getComputedStyle(scene).backgroundColor
      context.fillRect(0, 0, 1, 1)
      return [
        Array.from(context.getImageData(0, 0, 1, 1).data),
        getComputedStyle(scene.querySelector('.night-disc path')).fill,
      ]
    })
  const redSky = [[255, 0, 37, 255], 'rgb(255, 255, 255)']
  assert.deepEqual(await nightPalette(), redSky)
  await page.tap('[data-act=leg-1]')
  assert.deepEqual(await nightPalette(), redSky)
  await page.tap('[data-act=day-1]')
  assert.equal(await button.isVisible(), false)
  assert.equal(count, 3, 'connection errors use backoff')
  assert.deepEqual(errors, [])
  console.log('Weather, date switching, local sunlight, cache and offline fallback passed.')
} finally {
  await browser.close()
}
