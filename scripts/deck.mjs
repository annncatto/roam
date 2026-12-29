import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const url = process.env.URL || 'http://127.0.0.1:5173/'
const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || 'chrome' })
const city = {
  name: '布宜诺斯艾利斯',
  en: 'Buenos Aires',
  code: 'AR',
  lon: -58.38,
  lat: -34.6,
  zoom: 13,
}
const trip = {
  id: 'deck-test',
  city,
  start: '2027-05-01',
  end: '2027-05-09',
  hotels: [],
  day: 0,
  days: Array.from({ length: 9 }, (_, day) =>
    Array.from({ length: day === 2 ? 0 : 9 }, (_, i) => ({
      id: day + '-' + i,
      name: '地点 ' + i,
      lon: city.lon + i * 0.008,
      lat: city.lat + Math.sin(i) * 0.008,
    })),
  ),
}

async function openTrip(mobile) {
  const page = await browser.newPage({
    viewport: mobile ? { width: 320, height: 568 } : { width: 1140, height: 760 },
    isMobile: mobile,
    hasTouch: mobile,
    reducedMotion: 'reduce',
  })
  page.setDefaultTimeout(8000)
  page.on('pageerror', (error) => {
    throw error
  })
  await page.route(/^https?:/, (route) =>
    new URL(route.request().url()).origin === new URL(url).origin ? route.continue() : route.abort(),
  )
  await page.addInitScript((t) => localStorage.setItem('roam.trips.v1', JSON.stringify([t])), trip)
  await page.goto(url)
  await page.click('.trips')
  await page.click('dialog [data-i="0"]')
  await page.waitForSelector('.days')
  await page.evaluate(() => document.fonts.ready)
  return page
}

// Check the rendered columns after a card reflow, including the skewed digit.
async function checkColumns(page) {
  const { numbers, labels, edges, height } = await page.locator('#card').evaluate((card) => {
    const rects = (selector) =>
      Array.from(card.querySelectorAll(selector), (e) => e.getBoundingClientRect())
    const band = card.querySelector('.target').getBoundingClientRect()
    const bounds = card.getBoundingClientRect()
    return {
      edges: [band.left - bounds.left, bounds.right - band.right],
      numbers: rects('.stop-line .seq').map((r) => r.x + r.width / 2),
      labels: rects('.stop-detail strong span, .current .leg, .pair-meta').map((r) => r.x),
      height: band.height,
    }
  })
  assert.ok(
    edges.every((delta) => delta >= -0.5),
    'highlight protrudes outside card',
  )
  for (const axis of [numbers, labels]) {
    assert.ok(axis.length >= 2)
    assert.ok(Math.max(...axis) - Math.min(...axis) < 0.5, 'Misaligned column: ' + axis)
  }
  return height
}

async function desktopTest() {
  const page = await openTrip(false)
  const card = page.locator('#card')
  const tab = page.locator('[data-act="day-1"]')
  const initial = await card.boundingBox()
  await tab.hover()
  await page.mouse.down()
  await page.mouse.move(initial.x + 300, initial.y + 75, { steps: 12 })
  await page.mouse.up()
  const moved = await card.boundingBox()
  assert.ok(moved.x > initial.x + 100)
  assert.equal(await card.getAttribute('data-view'), 'day0', 'dragging must not activate a tab')
  await tab.click()
  assert.equal(await card.getAttribute('data-view'), 'day1')
  await page.click('.fold')
  await page.click('#openCard')
  assert.equal((await card.boundingBox()).x, moved.x)
  await page.locator('.days').hover()
  await page.mouse.wheel(0, 90)
  await page.waitForFunction(() => document.querySelector('.days').scrollLeft > 0)
  await page.locator('.stop-detail').first().hover()
  await page.waitForSelector('[data-stops~="0"].linked')
  await page.locator('.stop-detail').nth(1).hover()
  await page.waitForSelector('.stop-line[data-stop="1"].linked')
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((a) => a.transitionProperty === 'translate')
        .map((a) => a.finished),
    ),
  )
  await checkColumns(page)
  await page.locator('.leg').first().hover()
  const leg = page.locator('.leg').first()
  assert.equal(await leg.evaluate((el) => getComputedStyle(el).color), 'rgb(28, 29, 35)')
  await leg.click()
  await page.waitForSelector('.pair-nav')
  assert.equal(await page.locator('.stop-line').count(), 2)
  assert.equal(await page.locator('.stop-scene').count(), 1)
  await checkColumns(page)
  await page.click('[aria-label="下一段"]')
  assert.equal(await page.locator('.target').getAttribute('data-stop'), '2')
  await page.click('[aria-label="上一段"]')
  assert.equal(await page.locator('.target').getAttribute('data-stop'), '1')
  await page.keyboard.press('ArrowRight')
  assert.equal(await page.locator('.target').getAttribute('data-stop'), '2')
  await page.keyboard.press('ArrowLeft')
  assert.equal(await page.locator('.target').getAttribute('data-stop'), '1')
  await page.keyboard.press('Escape')
  assert.equal(await page.locator('.stop').count(), 9)
  const list = page.locator('.stops')
  const saved = await list.evaluate((el) => {
    el.scrollTop = el.scrollHeight
    return el.scrollTop
  })
  await page.click('[data-act=leg-8]')
  await page.click('.pair-nav [aria-expanded=true]')
  assert.equal(await list.evaluate((el) => el.scrollTop), saved)
  await page.close()
}

async function phoneTest() {
  const page = await openTrip(true)
  const touch = await page.context().newCDPSession(page)
  async function swipe(selector, dx, dy) {
    const { x, y, width, height } = await page.locator(selector).first().boundingBox()
    for (let i = 0; i <= 10; i++) {
      await touch.send('Input.dispatchTouchEvent', {
        type: i ? 'touchMove' : 'touchStart',
        touchPoints: [{ x: x + width / 2 + (dx * i) / 10, y: y + height / 2 + (dy * i) / 10 }],
      })
      await page.waitForTimeout(18)
    }
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  }
  const tap = (name) => page.tap('[data-act="' + name + '"]')
  const fits = (selector) => page.locator(selector).evaluate((e) => e.scrollHeight <= e.clientHeight + 1)
  assert.ok(await fits('.city-name'))
  const height = await checkColumns(page)
  await tap('visit-0')
  assert.equal(await checkColumns(page), height, 'next stop should not change single-line band height')
  await tap('leg-1')
  assert.equal(await checkColumns(page), height)
  await tap('back')
  await tap('visit-0')
  await swipe('.drag', 0, 84)
  await page.waitForFunction(() => document.querySelector('.stop-detail span').textContent === '地点 1')
  await tap('day-1')
  await swipe('[data-act="day-1"]', 2, 74)
  await page.waitForSelector('#openCard')
  // Chrome suppresses a tap in the same frame as a synthetic scroll gesture.
  await page.waitForTimeout(160)
  await page.tap('#openCard')
  await page.waitForSelector('.days')
  assert.equal(await page.locator('.days .active').getAttribute('data-act'), 'day-1')
  await swipe('[data-act="day-2"]', -86, 4)
  await page.waitForFunction(() => document.querySelector('.days').scrollLeft > 0)
  await tap('day-4')
  await tap('view')
  assert.ok(await page.locator('.stats').isVisible())
  await tap('view')
  await swipe('.stops', 0, -76)
  await page.waitForFunction(() => document.querySelector('.stops').scrollTop > 0)
  await tap('day-3')
  assert.equal(await page.locator('.stops').evaluate((e) => e.scrollTop), 0)
  await tap('day-2')
  assert.equal(await page.locator('.stop').count(), 0)
  await tap('find-spot')
  await page.fill('.find input', '博物馆')
  await page.tap('.fold')
  await page.tap('#openCard')
  assert.equal(await page.inputValue('.find input'), '博物馆')
  await tap('back')
  await tap('edit')
  assert.ok(await fits('.setup-body'), 'all six weeks of the calendar should fit')
  assert.ok((await page.locator('.cancel').boundingBox()).height < 40)
  await tap('next')
  await tap('next')
  await tap('split')
  assert.ok(await fits('#body'), 'only the list should scroll')
  assert.ok(!(await fits('.setup-body')))
  await page.setViewportSize({ width: 568, height: 320 })
  await tap('step-0')
  assert.ok(await fits('#body'))
  assert.ok((await page.locator('.setup-body').boundingBox()).height > 90)
  await page.close()
}

try {
  await desktopTest()
  await phoneTest()
  console.log('Deck checks passed on desktop and 320 × 568 touch viewport.')
} finally {
  await browser.close()
}
