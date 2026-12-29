import { test } from 'node:test'
import assert from 'node:assert/strict'

const city = { name: '青岛', lat: 36.0663, lon: 120.355, note: 'private' }
const key = 'yaoye.weather.v1'
const hour = 3600000
let revision = 0
const reload = async () => (await import('../src/weather.js?test=' + ++revision)).getWeather
function forecast(timezone = 'Asia/Shanghai') {
  return {
    timezone,
    daily: {
      time: ['2028-02-28', '2028-02-29', '2028-03-01'],
      weather_code: [0, 61, 3],
      temperature_2m_min: [-3.5, 0, 1],
      temperature_2m_max: [2, 6.5, 5],
      precipitation_probability_max: [0, 76, null],
    },
  }
}

function environment(t, now = '2028-02-28T01:00Z') {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.parse(now) })
  const store = new Map([['roam.trips.v1', 'private']])
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { getItem: (k) => store.get(k), setItem: (k, v) => store.set(k, v) },
  })
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous)
    else delete globalThis.localStorage
  })
  const request = t.mock.method(globalThis, 'fetch', async () => Response.json(forecast()))
  return { store, request: request.mock }
}

test('requests only city coordinates and maps local dates without turning missing rain into zero', async (t) => {
  const { request } = environment(t)
  const getWeather = await reload()
  assert.deepEqual(await getWeather(city), {
    timezone: 'Asia/Shanghai',
    expiresAt: Date.now() + 3 * hour,
    daily: {
      '2028-02-28': { code: 0, min: -3.5, max: 2, rain: 0 },
      '2028-02-29': { code: 61, min: 0, max: 6.5, rain: 76 },
      '2028-03-01': { code: 3, min: 1, max: 5, rain: null },
    },
  })
  const [input, options] = request.calls[0].arguments
  const url = new URL(input)
  assert.equal(url.origin + url.pathname, 'https://api.open-meteo.com/v1/forecast')
  assert.deepEqual(Object.fromEntries(url.searchParams), {
    latitude: String(city.lat),
    longitude: String(city.lon),
    timezone: 'auto',
    forecast_days: '16',
    daily: 'weather_code,temperature_2m_min,temperature_2m_max,precipitation_probability_max',
  })
  assert.equal(options.credentials, 'omit')
  assert.equal(options.referrerPolicy, 'no-referrer')
})

test('persistent cache expires at three hours and evicts old cities without touching trips', async (t) => {
  const { store, request } = environment(t)
  let getWeather = await reload()
  const first = await getWeather(city)
  t.mock.timers.tick(3 * hour - 1)
  getWeather = await reload()
  assert.deepEqual(await getWeather({ ...city, name: 'Qingdao' }), first)
  assert.equal(request.callCount(), 1)
  t.mock.timers.tick(1)
  await getWeather(city)
  assert.equal(request.callCount(), 2)
  for (let lat = 0; lat < 5; lat++) await getWeather({ lat, lon: 0 })
  assert.equal(store.size, 2)
  assert.equal(store.get('roam.trips.v1'), 'private')
  assert.equal(JSON.parse(store.get(key)).length, 4)
  assert.ok(!store.get(key).includes('private'))
  await getWeather({ lat: 0, lon: 0 })
  assert.equal(request.callCount(), 8)
})

test('destination midnight invalidates a fresh cache before the UTC date changes', async (t) => {
  const { request } = environment(t, '2028-02-28T15:59Z')
  const getWeather = await reload()
  await getWeather(city)
  t.mock.timers.tick(60000)
  const next = forecast()
  next.daily.time = ['2028-02-29', '2028-03-01', '2028-03-02']
  request.mockImplementationOnce(async () => Response.json(next))
  const result = await getWeather(city)
  assert.equal(request.callCount(), 2)
  assert.equal(result.daily['2028-02-28'], undefined)
  assert.equal(result.daily['2028-03-02'].max, 5)
})

test('broken, full or disabled storage leaves the memory cache usable', async (t) => {
  const { request, store } = environment(t)
  store.set(key, '{')
  localStorage.setItem = () => {
    throw new DOMException('full', 'QuotaExceededError')
  }
  const getWeather = await reload()
  assert.deepEqual(await getWeather(city), await getWeather(city))
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    get() {
      throw new DOMException('denied', 'SecurityError')
    },
  })
  const offline = await reload()
  assert.deepEqual(await offline(city), await offline(city))
  assert.equal(request.callCount(), 2)
})

test('rejects invalid inputs, retries errors and omits unusable dates or values', async (t) => {
  const { request, store } = environment(t)
  const getWeather = await reload()
  for (const lat of ['36', 91, NaN, Infinity]) await assert.rejects(getWeather({ ...city, lat }))
  assert.equal(request.callCount(), 0)
  for (const response of [
    new Response('', { status: 429 }),
    Response.json({}),
    Response.json(forecast('Invalid/Zone')),
    Response.json({ ...forecast(), daily: { time: ['2028-02-28'] } }),
  ]) {
    request.mockImplementationOnce(async () => response)
    await assert.rejects(getWeather(city))
    assert.equal(store.has(key), false)
  }
  const partial = forecast()
  partial.daily.time[0] = '2028-02-30'
  partial.daily.temperature_2m_min[1] = null
  partial.daily.precipitation_probability_max[2] = 110
  request.mockImplementationOnce(async () => Response.json(partial))
  assert.deepEqual((await getWeather(city)).daily, {
    '2028-03-01': { code: 3, min: 1, max: 5, rain: null },
  })
})

test('switching cities discards a late response even without AbortSignal.any', async (t) => {
  const { request, store } = environment(t)
  const original = Object.getOwnPropertyDescriptor(AbortSignal, 'any')
  Object.defineProperty(AbortSignal, 'any', { configurable: true, value: undefined })
  t.after(() => Object.defineProperty(AbortSignal, 'any', original))
  const getWeather = await reload()
  const controller = new AbortController()
  const options = { signal: controller.signal }
  const late = Promise.withResolvers()
  request.mockImplementationOnce(() => late.promise)
  const old = getWeather(city, options)
  controller.abort()
  assert.equal(request.calls[0].arguments[1].signal.aborted, true)
  late.resolve(Response.json(forecast()))
  await assert.rejects(old, { name: 'AbortError' })
  assert.equal(store.has(key), false)
  await getWeather(city)
  await assert.rejects(getWeather(city, options), { name: 'AbortError' })
  assert.equal(request.callCount(), 2)
})

test('a stalled request times out and does not block retry or abort completed reads', async (t) => {
  const { request } = environment(t)
  const getWeather = await reload()
  request.mockImplementationOnce(
    (_url, { signal }) =>
      new Promise((_, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason))
      }),
  )
  const pending = getWeather(city)
  t.mock.timers.tick(8000)
  await assert.rejects(pending, { name: 'TimeoutError' })
  await getWeather(city)
  t.mock.timers.tick(8000)
  assert.equal(request.calls[1].arguments[1].signal.aborted, false)
})
