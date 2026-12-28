// URL=http://127.0.0.1:4191/ node scripts/drive.mjs
import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const url = process.env.URL || 'http://127.0.0.1:4191/'
const path = [
  [36.061, 120.38],
  [36.061, 120.3802],
  [36.0612, 120.3802],
  [36.0612, 120.3804],
]
const position = ([latitude, longitude]) => ({ latitude, longitude, accuracy: 4 })
const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || 'chrome' })

async function check(mobile, allowed) {
  const device = mobile ? 'mobile' : 'desktop'
  const permission = allowed ? 'granted' : 'denied'
  const context = await browser.newContext({
    viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 },
    isMobile: mobile,
    hasTouch: mobile,
    deviceScaleFactor: mobile ? 2 : 1,
    reducedMotion: 'reduce',
    geolocation: position(path[0]),
    permissions: allowed ? ['geolocation'] : [],
  })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.setDefaultTimeout(12000)
  const activate = (selector) => (mobile ? page.tap(selector) : page.click(selector))
  const act = (action) => activate(`#planner [data-act="${action}"]:visible`)
  const drive = (action) => activate(`#drive [data-drive="${action}"]:visible`)
  const open = async () => {
    await act('drive')
    await page.locator('#drive').waitFor()
  }
  const getTracks = () =>
    page.evaluate(() => JSON.parse(localStorage.getItem('roam.trips.v1') || '[]')[0]?.tracks || [])
  try {
    await page.goto(url, { waitUntil: 'domcontentloaded' })
    const state = await page.evaluate(
      async () => (await navigator.permissions.query({ name: 'geolocation' })).state,
    )
    assert.equal(state, permission)
    await page.fill('#destination input', '青岛')
    await page.keyboard.press('Enter')
    await page.locator('.cal-root').waitFor()
    // Exercise both entry points on each device.
    if (mobile !== allowed) for (let i = 0; i < 3; i++) await act('next')
    await open()
    await drive('record')
    if (allowed) {
      await page.locator('#map .track-fix').waitFor()
      for (const point of path.slice(1)) {
        // Chromium supplies real fix timestamps. Keep the simulated drive at road speed.
        await page.waitForTimeout(1100)
        await context.setGeolocation(position(point))
      }
      await page.waitForFunction(() =>
        [...document.querySelectorAll('#map path.track-line')].some(
          (line) => line.getTotalLength() > 12,
        ),
      )
      await page.locator('#map:not(.gliding)').waitFor()
      await drive('mark')
    } else {
      await page.locator('#toast').filter({ hasText: '未授权定位' }).waitFor()
      assert.equal(await page.locator('#map .track-fix').count(), 0)
      await drive('mark')
      const { width, height } = page.viewportSize()
      const x = Math.round(width * 0.57),
        y = Math.round(height * 0.42)
      if (mobile) await page.touchscreen.tap(x, y)
      else await page.mouse.click(x, y)
    }

    const name = allowed ? '海边停靠' : '手动标记'
    const note = '傍晚再来看看'
    await page.locator('#modal[open] input[name=name], #map .track-flag').first().waitFor()
    if (!(await page.isVisible('#modal[open]'))) await activate('#map .track-flag')
    await page.fill('#modal input[name=name]', name)
    await page.fill('#modal textarea', note)
    await activate('#modal .primary')
    await page.locator('#modal[open]').waitFor({ state: 'hidden' })
    await page.locator('#map .track-flag').waitFor()
    if (allowed) {
      await drive('record')
      await page.locator('#map .track-fix').waitFor({ state: 'detached' })
    }
    await act('home')
    await page.locator('#drive').waitFor({ state: 'hidden' })
    const tracks = await getTracks()
    assert.equal(tracks.length, 1)
    const [track] = tracks
    assert.ok(Number.isFinite(track.ended) && track.ended >= track.started)
    assert.equal(track.marks.length, 1)
    const [mark] = track.marks
    assert.equal(mark.name, name)
    assert.equal(mark.note, note)
    assert.ok(Number.isFinite(mark.lat) && Number.isFinite(mark.lon))
    if (allowed) {
      assert.equal(track.segments.length, 1)
      assert.deepEqual(
        track.segments[0].map((p) => p.slice(0, 2)),
        path,
      )
      assert.deepEqual([mark.lat, mark.lon], path.at(-1))
      assert.ok(track.meters > 55 && track.meters < 62)
    } else {
      assert.deepEqual(track.segments, [])
      assert.equal(track.meters, 0)
    }

    // Reload the real saved trip. Merely reopening it must not resume GPS.
    await page.reload({ waitUntil: 'domcontentloaded' })
    await activate('.trips')
    await activate('#modal .choice')
    await open()
    await page.locator('#map .track-flag').waitFor()
    assert.equal(await page.locator('#map .track-fix').count(), 0)
    assert.equal((await page.locator('#map .track-line').count()) > 0, allowed)
    await activate('#map .track-flag')
    assert.equal(await page.inputValue('#modal input[name=name]'), name)
    assert.equal(await page.inputValue('#modal textarea'), note)
    assert.deepEqual(await getTracks(), tracks)
    if (allowed && !mobile) {
      // A sustained loss must split the track, leaving the unobserved gap uncharged.
      const status = (text) => page.locator('#drive strong').filter({ hasText: text }).waitFor()
      await activate('#modal [data-act=close]')
      await context.setGeolocation(position(path[0]))
      await drive('record')
      await page.locator('#map .track-fix').waitFor()
      await page.waitForTimeout(1100)
      await context.setGeolocation(position(path[1]))
      await status('76 m') // The first drive and one more 18 m leg.
      await context.setGeolocation(null)
      await status('等待定位')
      await page.waitForTimeout(2200)
      await context.setGeolocation(position(path[2]))
      await status('76 m')
      await page.waitForTimeout(1100)
      await context.setGeolocation(position(path[3]))
      await status('94 m')
      await drive('record')
      const persisted = await getTracks()
      assert.equal(persisted.length, 2)
      assert.deepEqual(persisted[0], track)
      assert.deepEqual(
        persisted[1].segments.map((s) => s.map((p) => p.slice(0, 2))),
        [path.slice(0, 2), path.slice(2)],
      )
      assert.ok(persisted[1].meters > 35 && persisted[1].meters < 37)
    }
    assert.deepEqual(errors, [])
    console.log(device, permission, Math.round(track.meters), 'm, saved marker restored')
  } catch (error) {
    console.error(device, permission, errors)
    throw error
  } finally {
    await context.close()
  }
}

try {
  for (const mobile of [false, true]) {
    await check(mobile, true)
    await check(mobile, false)
  }
} finally {
  await browser.close()
}
