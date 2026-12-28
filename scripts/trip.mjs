import assert from 'node:assert/strict'
import { chromium } from 'playwright'
const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || 'chrome' })
const p = await browser.newPage({
  viewport: process.env.MOBILE ? { width: 390, height: 844 } : { width: 1366, height: 830 },
})
const errors = []
p.on('pageerror', (err) => errors.push(err.message))
p.on('console', (m) => {
  if (m.type() === 'error') console.log(m.text().slice(0, 180))
})

p.setDefaultTimeout(12000)
const shot = async (n) => {
  await p.mouse.move(1, 1)
  await p.waitForTimeout(850)
  await p.waitForFunction(
    () => [...document.querySelectorAll('.leaflet-tile-loaded')].some((el) => el.offsetWidth > 0),
    null,
    { timeout: 6500 },
  )
  await p
    .waitForFunction(
      () =>
        !document.querySelector('#map .leaflet-tile-pane canvas.leaflet-tile:not(.leaflet-tile-loaded)'),
      null,
      { timeout: 3500 },
    )
    .catch(() => {})
  await p.waitForTimeout(270)
  await p.screenshot({ path: '/tmp/' + n + (process.env.MOBILE ? 'm' : '') + '.png' })
}
await p.goto(process.env.URL || 'http://127.0.0.1:5173/')
await p.waitForSelector('.pin')
await p.fill('#destination input', '青岛')
await p.keyboard.press('Enter')
await p.waitForSelector('#globe[hidden]', { state: 'attached' })
await p.waitForSelector('.cal-root')
await p.waitForTimeout(3200)
await shot('date')
const act = (a) => p.click('[data-act="' + a + '"]')
await act('next')
await act('find-arrival')
await p.locator('.choices .choice').first().click()
await act('next')
await act('find-hotel0')
await p.locator('.choices .choice').first().click()
await act('next')
for (const name of ['栈桥', '五四广场', '八大关']) {
  await act('find-spot')
  await p.locator('.choices button').filter({ hasText: name }).first().click()
}
await shot('route')
const stop = p.locator('[data-stop="1"] .stop-detail')
const pin = p.locator('[data-stops~="1"]')
await stop.hover()
assert.ok(await pin.evaluate((el) => el.classList.contains('linked')))
await p.mouse.move(1, 1)
await pin.locator('b').hover()
assert.ok(await p.locator('[data-stop="1"]').evaluate((el) => el.classList.contains('linked')))
const atRest = () => p.waitForSelector('#map:not(.gliding)')
const firstPosition = await pin.boundingBox()
await p.click('.fold')
await p.click('#openCard')
await atRest()
const afterFold = await pin.boundingBox()
assert.ok(Math.abs(afterFold.x - firstPosition.x) <= 1 && Math.abs(afterFold.y - firstPosition.y) <= 1)
await act('view')
await p.locator('.stats').waitFor()
assert.equal(await p.locator('#map .point').count(), 0)
await shot('trace')
await act('view')
await p.locator('#map .point').first().waitFor()
assert.equal(await p.locator('.stats').count(), 0)

// A real pan folds the card. Restoring it must keep the same map position.
const { width, height } = p.viewportSize()
const x = width * 0.66,
  y = height * 0.19
await p.mouse.move(x, y)
await p.mouse.down()
await p.mouse.move(x - 12, y + 3, { steps: 8 })
await p.mouse.up()
await p.locator('#openCard').waitFor()
assert.equal(await p.locator('#card').isVisible(), false)
await p.waitForTimeout(350)
const marker = p.locator('#map .point.planned').first()
const position = await marker.boundingBox()
await p.locator('#openCard').click()
await p.locator('#card').waitFor()
await p.waitForTimeout(350)
const restored = await marker.boundingBox()
assert.equal(restored.x, position.x)
assert.equal(restored.y, position.y)
await act('metro')
await shot('metro')
await p.evaluate(() => {
  window.strokes = []
  const animate = Element.prototype.animate
  Element.prototype.animate = function (frames, options) {
    if (this.tagName === 'path' && frames[0]?.strokeDasharray) window.strokes.push(options.duration)
    return animate.call(this, frames, options)
  }
})
await act('leg-1')
await act('leg-2')
await atRest()
assert.ok(await p.evaluate(() => window.strokes.includes(260)))
assert.equal(await p.locator('.point.planned').count(), 2)
assert.equal(await p.locator('.seq.focused').innerText(), '3')
await shot('mode')
await p.keyboard.press('Escape')
await p.locator('.stop-detail').nth(2).click()
await p.fill('textarea', '海边日落')
await p.click('.checkin')
await p.click('#modal .primary')
const row = p.locator('.stop')
const before = await row.nth(2).innerText()
const handle = await row.nth(2).locator('.drag').boundingBox()
const end = await row.nth(1).boundingBox()
await p.mouse.move(handle.x + 12, handle.y + 15)
await p.mouse.down()
await p.mouse.move(handle.x + 11, end.y + 3, { steps: 16 })
await p.mouse.up()
await p.waitForTimeout(300)
assert.notEqual(await row.nth(2).innerText(), before)
assert.match(await row.nth(1).innerText(), /五四广场/)
await act('home')
await p.reload()
await p.click('.trips')
const downloaded = p.waitForEvent('download')
await p.click('[data-act=backup]')
const backup = await (await downloaded).path()
await p.click('[data-act=delete-0]')
await p.click('dialog .primary')
await p.setInputFiles('dialog input', backup)
await p.click('dialog .choice')
await p.waitForSelector('#globe[hidden]', { state: 'attached' })
await p.getByText('海边日落', { exact: true }).waitFor()
await p.locator('[data-act=fold]:visible').click()
await p.waitForSelector('#openCard:visible')
await p.locator('[data-act=fold]:visible').click()
await act('day-1')
await act('find-spot')
await act('pin')
await p.mouse.click(p.viewportSize().width * 0.6, p.viewportSize().height * 0.25)
await p.fill('.manual', '观景台')
await p.click('dialog .primary')
await p.locator('.stop-detail').filter({ hasText: '观景台' }).waitFor()
assert.deepEqual(errors, [])
console.log('passed')
await browser.close()
