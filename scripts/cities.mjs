import assert from 'node:assert/strict'
import { chromium } from 'playwright'
const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || 'chrome' })
const page = await browser.newPage({ viewport: { width: 1366, height: 830 }, reducedMotion: 'reduce' })
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
await page.goto(process.env.URL || 'http://127.0.0.1:4173/')
const act = (key) => page.click('[data-act="' + key + '"]')
await page.click('#destination input')
const defaults = await page.locator('.results button').allTextContents()
assert.equal(defaults.length, 5)
assert.ok(defaults.every((name) => !name.includes('青岛')))
for (const [city, filename, spots] of [
  ['东京', 'tokyo', ['浅草寺', '秋叶原', '皇居', '东京塔']],
  ['巴黎', 'paris', ['卢浮宫', '奥赛博物馆', '埃菲尔铁塔', '凯旋门']],
]) {
  await page.fill('#destination input', city)
  await page.keyboard.press('Enter')
  await page.locator('.point').first().waitFor()
  assert.equal(await page.locator('.city-name').innerText(), city)
  for (let i = 0; i < 3; i++) await act('next')
  await act('find-spot')
  for (const spot of spots)
    await page.locator('.choices [data-place]').filter({ hasText: spot }).first().click()
  await act('add-places')
  assert.deepEqual(await page.locator('.stops .stop-detail span').allTextContents(), spots)
  const screenshot = async (suffix) => {
    await page.mouse.move(1, 1)
    await page.waitForTimeout(1500)
    await page.screenshot({ path: '/tmp/' + filename + '-' + suffix + '.png' })
  }
  await screenshot('route')
  await page.locator('.stop-detail').nth(1).hover()
  assert.equal(await page.locator('.map-anchor.linked').count(), 1)
  await act('view')
  assert.equal(await page.locator('.point').count(), 0)
  await screenshot('trace')
  await act('view')
  await act('leg-2')
  assert.equal(await page.locator('.planned').count(), 2)
  await screenshot('pair')
  await act('home')
  console.log(city, 'passed')
}
assert.deepEqual(errors, [])
await browser.close()
