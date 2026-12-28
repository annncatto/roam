// URL=http://127.0.0.1:4173/ node scripts/zoom.mjs
// TILE=/path/to/urban.pbf repeats one dense tile without variable network latency.
// CPU=4 simulates a slower device. MAX_TILE_CSS_PX=8192 permits the old renderer
// to finish the same benchmark when comparing results.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const { URL = 'http://127.0.0.1:4173/', CITY = '上海', TILE, MOBILE, METRO } = process.env
const width = Number(process.env.W || (MOBILE ? 390 : 1440))
const height = Number(process.env.H || (MOBILE ? 844 : 900))
const dpr = Number(process.env.DPR || 2)
const cpu = Number(process.env.CPU || 1)
const rounds = Number(process.env.ROUNDS || 1)
const budget = Number(process.env.BUDGET_MS || 1500)
const tileBudget = Number(process.env.MAX_TILE_CSS_PX || 1024)
const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || 'chrome' })
const page = await browser.newPage({
  viewport: { width, height },
  deviceScaleFactor: dpr,
  reducedMotion: 'reduce',
})
page.setDefaultTimeout(12000)
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
page.on('crash', () => errors.push('Renderer crashed'))
let requests = 0
page.on('request', (r) => {
  if (r.url().includes('.pbf')) requests++
})
const act = (action) => page.locator('#planner [data-act="' + action + '"]:visible').click()
const wait = (ms) => page.waitForTimeout(ms)
const results = []

async function setup() {
  if (cpu > 1) {
    const devtools = await page.context().newCDPSession(page)
    await devtools.send('Emulation.setCPUThrottlingRate', { rate: cpu })
  }
  if (TILE) {
    const body = await readFile(TILE)
    const headers = { 'Access-Control-Allow-Origin': '*' }
    await page.route('https://tiles.openfreemap.org/**', (route) =>
      route.fulfill({
        headers,
        ...(route.request().url().includes('.pbf')
          ? { body, contentType: 'application/x-protobuf' }
          : { json: { tiles: ['https://tiles.openfreemap.org/{z}/{x}/{y}.pbf'] } }),
      }),
    )
  }
  await page.goto(URL, { waitUntil: 'domcontentloaded' })
  await page.fill('#destination input', CITY)
  await page.keyboard.press('Enter')
  await page.waitForSelector('#globe[hidden]', { state: 'attached' })
  await page.waitForSelector('.cal-root')
  for (let i = 0; i < 3; i++) await act('next')
  await act('find-spot')
  for (let i = 0; i < 4; i++) await page.locator('.choices [data-place]').nth(i).click()
  await act('add-places')
  if (METRO !== '0') {
    await act('metro')
    await page.waitForSelector('#lines button:visible')
  }
  await act('overview')
  await page.waitForSelector('#map .leaflet-tile-loaded')
  await wait(600)
  await page.evaluate(() => {
    // Measure the distance between fixed landmarks on screen to verify actual
    // magnification, independently of tile provider and overzoom implementation.
    const span = () => {
      const [a, b] = [...document.querySelectorAll('#map .point.planned')]
        .slice(0, 2)
        .map((el) => el.getBoundingClientRect())
      return a && b ? Math.hypot(b.x - a.x, b.y - a.y) : 0
    }
    const initial = span()
    if (!initial) throw new Error('No pair of distinct planned landmarks to measure zoom')
    let last = performance.now(),
      frames = [],
      tasks = [],
      response = []
    function frame() {
      const now = performance.now()
      frames.push(now - last)
      last = now
      requestAnimationFrame(frame)
    }
    requestAnimationFrame(frame)
    const observer = new PerformanceObserver((list) =>
      tasks.push(...list.getEntries().map((t) => t.duration)),
    )
    observer.observe({ type: 'longtask' })
    for (const type of ['wheel', 'click', 'pointerup']) {
      document.addEventListener(
        type,
        (e) => {
          if (e.target.closest('#planner'))
            requestAnimationFrame(() => response.push(performance.now() - e.timeStamp))
        },
        { capture: true, passive: true },
      )
    }
    const quantile = (arr, p = 1) =>
      Math.round([...arr].sort((a, b) => a - b)[Math.ceil(p * arr.length) - 1] || 0)
    window.zoomSample = () => {
      const tiles = [...document.querySelectorAll('#map .leaflet-tile')]
      const data = {
        frames: frames.length,
        p95ms: quantile(frames, 0.95),
        maxGapMs: quantile(frames),
        inputToFrameMs: quantile(response),
        longTasks: tasks.length,
        longestTaskMs: quantile(tasks),
        magnification: +(span() / initial).toFixed(1),
        loaded: tiles.filter((t) => t.classList.contains('leaflet-tile-loaded')).length,
        canvases: tiles.filter((t) => t.tagName === 'CANVAS').length,
        tileMP: +(tiles.reduce((sum, t) => sum + t.width * t.height, 0) / 1e6).toFixed(1),
        maxTileCssPx: Math.round(Math.max(0, ...tiles.map((t) => t.getBoundingClientRect().width))),
      }
      frames = []
      tasks = []
      response = []
      return data
    }
  })
}

async function sample(stage) {
  const data = await page.evaluate(() => window.zoomSample())
  console.log(stage, JSON.stringify({ ...data, requests }))
  results.push({ stage, ...data })
  return data
}

async function stress(source) {
  const x = Math.round(width * 0.61),
    y = Math.round(height * 0.31)
  await page.mouse.move(x, y)
  const zoom = async (direction) => {
    if (source === 'wheel') {
      await page.mouse.move(x, y)
      for (let i = 0; i < 7; i++) {
        await page.mouse.wheel(0, direction * -180)
        await wait(70)
      }
    } else {
      const box = await page
        .locator(direction === 1 ? '#planner [data-act=in]' : '#planner [data-act=out]')
        .boundingBox()
      for (let i = 0; i < 8; i++) {
        await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
        await wait(55)
      }
    }
    await wait(420)
  }
  await zoom(1)
  const high = await sample(source + ' high')
  assert.ok(high.magnification >= 16, 'Map did not reach high zoom')
  if (TILE) {
    assert.ok(high.canvases > 0, 'No vector tiles mounted at high zoom')
    await page.waitForSelector('#map canvas.leaflet-tile-loaded')
  }
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x - 110, y + 80, { steps: 12 })
  await page.mouse.up()
  await page.waitForSelector('#openCard')
  await wait(280)
  assert.equal(await page.locator('#card').isVisible(), false)
  await sample(source + ' pan')
  await zoom(-1)
  const low = await sample(source + ' low')
  assert.ok(low.magnification < high.magnification / 8, 'Zoom-out failed')
  await act('overview')
  await wait(320)
  const overview = await sample(source + ' overview')
  assert.ok(Math.abs(overview.magnification - 1) < 0.1, 'City overview did not restore scale')
  const start = performance.now()
  await page.click('#openCard')
  await act('fit')
  await act('day-1')
  await page.waitForSelector('.daybar [data-act=day-1].active')
  await act('day-0')
  await page.waitForSelector('.daybar [data-act=day-0].active')
  assert.equal(await page.locator('.stop-detail').count(), 4)
  console.log('Restore, fit and switch days twice (ms)', Math.round(performance.now() - start))
  await act('overview')
  await wait(400)
  await sample(source + ' schedule')
}

try {
  console.log({
    URL,
    CITY,
    width,
    height,
    dpr,
    cpu,
    rounds,
    metro: METRO !== '0',
    tiles: TILE || 'live',
  })
  await setup()
  await wait(120)
  await sample('ready')
  for (let round = 0; round < rounds; round++) {
    await stress('wheel')
    await stress('button')
  }
  assert.deepEqual(errors, [])
  const phases = results.slice(1)
  console.log(
    'Stress summary',
    JSON.stringify({
      longTasks: phases.reduce((sum, r) => sum + r.longTasks, 0),
      maxGapMs: Math.max(...phases.map((r) => r.maxGapMs)),
      maxInputToFrameMs: Math.max(...phases.map((r) => r.inputToFrameMs)),
      maxTileCssPx: Math.max(...phases.map((r) => r.maxTileCssPx)),
    }),
  )
  for (const r of phases) {
    // At stable high zoom an individual tile should stay near its native 512px
    // grid. Catch 8192px overzoom even on a fast machine that survives it.
    if (r.stage.endsWith(' pan') && r.canvases)
      assert.ok(
        r.maxTileCssPx <= tileBudget,
        `${r.stage} drew a ${r.maxTileCssPx}px tile (limit ${tileBudget}px)`,
      )
    assert.ok(
      r.frames > 0 && r.maxGapMs < budget && r.inputToFrameMs < budget,
      'Unresponsive map during ' + r.stage,
    )
  }
  console.log('Zoom stress passed')
} finally {
  await browser.close()
}
