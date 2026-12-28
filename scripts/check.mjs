import { chromium } from 'playwright'
import assert from 'node:assert/strict'

const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || 'chrome' })
const page = await browser.newPage({
  viewport: { width: 1440, height: 900 },
  reducedMotion: 'reduce',
})
const errors = []
page.on('pageerror', (err) => errors.push(err.message))
await page.goto(process.env.URL || 'http://127.0.0.1:5173/')
await page.waitForSelector('.pin')
const shot = async (n) => {
  await page.mouse.move(1, 1)
  await page.screenshot({ path: '/tmp/' + n + '.png' })
}
await shot('globe')
await page.mouse.click(1105, 350)
await page.waitForSelector('.results button')
assert.ok((await page.locator('.results button').count()) <= 5)
assert.match(await page.locator('.results').textContent(), /中国/)
await page.keyboard.press('Escape')
await page.click('.reset')
await page.click('.style-picker')
await page.click('[data-theme="2"]')
assert.equal(await page.locator('body').getAttribute('data-style'), '2')
await page.setViewportSize({ width: 390, height: 844 })
await page.waitForTimeout(250)
await shot('mobile-globe')
await page.locator('.pin').filter({ hasText: '东京' }).first().click()
await page.waitForSelector('#globe[hidden]', { state: 'attached' })
await page.waitForSelector('.cal-root')
await page.waitForSelector('.point')
assert.deepEqual(errors, [])
await browser.close()
