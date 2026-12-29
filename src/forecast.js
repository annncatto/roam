import {
  Cloud,
  CloudDrizzle,
  CloudFog,
  CloudLightning,
  CloudRain,
  CloudSnow,
  CloudSun,
  Sun,
} from 'lucide'
import { $, dialog, icon } from './ui'
import { sunlight } from './solar'
import { getWeather } from './weather'
import './forecast.css'

function conditions(code) {
  if (code === 0) return [Sun, '晴']
  if (code === 1 || code === 2) return [CloudSun, code === 1 ? '晴间多云' : '多云']
  if (code === 3) return [Cloud, '阴']
  if (code === 45 || code === 48) return [CloudFog, '雾']
  if (code >= 95) return [CloudLightning, '雷雨']
  if (code === 56 || code === 57 || code === 66 || code === 67) return [CloudRain, '冻雨']
  if (code >= 51 && code <= 55) return [CloudDrizzle, '毛毛雨']
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return [CloudSnow, '雪']
  if (code >= 80 && code <= 82) return [CloudRain, '阵雨']
  if (code >= 61 && code <= 65) return [CloudRain, '雨']
  return [Cloud, '天气预报']
}

function showForecast(button, city, info) {
  const [glyph, label] = conditions(info.code)
  const high = Math.round(info.max)
  const low = Math.round(info.min)
  const date = button.dataset.date.replaceAll('-', '.')
  const rain = info.rain === null ? '' : '降水概率 ' + Math.round(info.rain) + '%'
  button.innerHTML = icon(glyph, 18) + '<span>' + high + '°</span>'
  button.ariaLabel = button.title = [date, label, '最高 ' + high + '°C', '最低 ' + low + '°C', rain]
    .filter(Boolean)
    .join(' · ')
  button.onclick = () =>
    dialog(
      city.name,
      `<section class="daily-weather">
      <time>${date}</time>
      <div>${icon(glyph, 42)}<strong>${low}°</strong><span>–</span><strong>${high}°</strong></div>
      <footer><span>${label}${rain ? ' · ' + rain : ''}</span><a href="https://open-meteo.com/" target="_blank" rel="noreferrer">Open-Meteo ↗</a></footer>
    </section>`,
    )
}

// The illustration follows the destination's current sun. Weather follows the
// selected travel date. Neither changes the trip or moves the map camera.
export function localSky(card, city) {
  const controller = new AbortController()
  let forecast, localDay, fetchedDay, pending, timer
  let minute
  let retry = 0
  function light(now) {
    const sky = sunlight(city, now)
    for (const [name, value] of Object.entries({
      'sun-x': sky.x.toFixed(2) + '%',
      'sun-y': sky.y.toFixed(2) + '%',
      disc: sky.sun.toFixed(3),
      night: sky.night.toFixed(3),
      daylight: (sky.daylight * 100).toFixed(2) + '%',
    }))
      card.style.setProperty('--' + name, value)
  }
  function update() {
    clearTimeout(timer)
    if (controller.signal.aborted || document.hidden || card.hidden) return
    const now = Date.now()
    const button = $('.forecast', card)
    if (!button && !$('.stop-scene', card)) return
    const tick = Math.floor(now / 60000)
    if (minute !== tick) {
      minute = tick
      light(now)
    }
    timer = setTimeout(update, 60010 - (now % 60000))
    if (!button) return
    const date = button.dataset.date
    if (forecast && (now >= forecast.expiresAt || localDay.format(now) !== fetchedDay)) forecast = null
    const info = forecast?.daily[date]
    // Before the time zone is known, allow for both sides of the date line.
    const offset = Math.floor(Date.parse(date) / 86400000) - Math.floor(now / 86400000)
    const loading = !forecast && now >= retry && offset >= -1 && offset <= 16
    // Reserve the slot while loading, so the dates do not move under a tap.
    button.hidden = !info && !loading
    button.disabled = !info
    if (info && !button.onclick) showForecast(button, city, info)
    if (!info) button.onclick = null
    if (!loading || pending) return
    pending = getWeather(city, { signal: controller.signal })
      .then((data) => {
        localDay = new Intl.DateTimeFormat('en', { timeZone: data.timezone })
        fetchedDay = localDay.format(Date.now())
        forecast = data
      })
      .catch(() => {
        retry = Date.now() + 10 * 60000
      })
      .finally(() => {
        pending = null
        if (!controller.signal.aborted) update()
      })
  }
  document.addEventListener('visibilitychange', update, { signal: controller.signal })
  return {
    update,
    remove() {
      controller.abort()
      clearTimeout(timer)
    },
  }
}
