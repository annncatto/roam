const fields = [
  'weather_code',
  'temperature_2m_min',
  'temperature_2m_max',
  'precipitation_probability_max',
]
const storageKey = 'yaoye.weather.v1'
const ttl = 3 * 60 * 60 * 1000
const maxCities = 4
const maxChars = 6144
const cache = new Map()
let loaded = false

// A single bounded key keeps forecast data independent of trip backups.
function readCache() {
  if (loaded) return
  loaded = true
  try {
    const raw = localStorage.getItem(storageKey)
    if (!raw || raw.length > maxChars) return
    const entries = JSON.parse(raw)
    if (Array.isArray(entries)) {
      for (const entry of entries.slice(-maxCities))
        if (Array.isArray(entry) && typeof entry[0] === 'string') cache.set(entry[0], entry[1])
    }
  } catch {
    // Storage may be disabled or contain an incomplete value.
  }
}

function remember(key, entry) {
  cache.delete(key)
  cache.set(key, entry)
  if (cache.size > maxCities) cache.delete(cache.keys().next().value)
  try {
    const raw = JSON.stringify([...cache])
    if (raw.length <= maxChars) localStorage.setItem(storageKey, raw)
  } catch {
    // The in-memory cache remains usable when storage is full.
  }
}

// Open-Meteo supplies civil dates. A destination midnight ends the cache
// window even when the browser's own date and the forecast TTL haven't changed.
function unpack({ at, timezone, rows }, now) {
  if (
    !Number.isFinite(at) ||
    now < at ||
    now - at >= ttl ||
    typeof timezone !== 'string' ||
    !timezone ||
    timezone.length > 80 ||
    !Array.isArray(rows) ||
    rows.length > 16
  )
    return
  const day = new Intl.DateTimeFormat('en', { timeZone: timezone })
  if (day.format(at) !== day.format(now)) return
  const daily = {}
  for (const row of rows) {
    if (!Array.isArray(row)) continue
    const [date, code, min, max, rain] = row
    if (
      typeof date !== 'string' ||
      !/^\d{4}-\d\d-\d\d$/.test(date) ||
      !Number.isFinite(Date.parse(date)) ||
      !new Date(date).toISOString().startsWith(date) ||
      !Number.isInteger(code) ||
      code < 0 ||
      code > 99 ||
      !Number.isFinite(min) ||
      !Number.isFinite(max) ||
      min > max ||
      min < -100 ||
      max > 100
    )
      continue
    daily[date] = {
      code,
      min,
      max,
      rain: Number.isFinite(rain) && rain >= 0 && rain <= 100 ? rain : null,
    }
  }
  if (Object.keys(daily).length) return { timezone, daily, expiresAt: at + ttl }
}

function checkAbort(signal) {
  if (signal?.aborted) throw signal.reason ?? new DOMException('Aborted', 'AbortError')
}

// Older WebKit lacks AbortSignal.any. Forward both cancellation and timeout
// through one controller, including while the response body is being read.
async function request(params, signal) {
  const controller = new AbortController()
  const cancel = () => controller.abort(signal.reason)
  signal?.addEventListener('abort', cancel, { once: true })
  const timer = setTimeout(
    () => controller.abort(new DOMException('Forecast timeout', 'TimeoutError')),
    8000,
  )
  try {
    const response = await fetch('https://api.open-meteo.com/v1/forecast?' + params, {
      signal: controller.signal,
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      cache: 'no-store',
    })
    if (!response.ok) throw new Error('Forecast unavailable')
    const data = await response.json()
    checkAbort(controller.signal)
    return data
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', cancel)
  }
}

export async function getWeather(city, { signal } = {}) {
  checkAbort(signal)
  const { lat, lon } = city
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180)
    throw new Error('Invalid city coordinates')
  const key = lat + ',' + lon
  const at = Date.now()
  readCache()
  if (cache.has(key)) {
    try {
      const prior = unpack(cache.get(key), at)
      if (prior) return prior
    } catch {
      // Ignore malformed records, including invalid time zone identifiers.
    }
    cache.delete(key)
  }
  const params = new URLSearchParams({
    latitude: lat,
    longitude: lon,
    timezone: 'auto',
    forecast_days: 16,
    daily: fields.join(','),
  })
  const { timezone, daily } = await request(params, signal)
  checkAbort(signal)
  if (!Array.isArray(daily?.time) || daily.time.length > 16) throw new Error('Invalid forecast')
  const rows = daily.time.map((date, i) => [date, ...fields.map((f) => daily[f]?.[i])])
  const entry = { at, timezone, rows }
  const value = unpack(entry, Date.now())
  if (!value) throw new Error('Invalid or expired forecast')
  remember(key, entry)
  return value
}
