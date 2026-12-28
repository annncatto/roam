import { readTrips, saveTrips } from './storage'
import { $, btn, dialog, modal, esc, icon, toast } from './ui'
import './library.css'

function download(trips) {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify({ roam: 1, trips })], { type: 'application/json' }),
  )
  const a = document.createElement('a')
  a.href = url
  a.download = 'Yaoye-' + new Date().toISOString().slice(0, 10) + '.json'
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}

function validate(trip) {
  const validPoint = (p) =>
    typeof p?.name === 'string' &&
    Number.isFinite(p.lat) &&
    Number.isFinite(p.lon) &&
    Math.abs(p.lat) <= 90 &&
    Math.abs(p.lon) <= 180
  const dates = [trip.start, trip.end]
  const n = 1 + (Date.parse(trip.end) - Date.parse(trip.start)) / 86400000
  return (
    typeof trip.id === 'string' &&
    validPoint(trip.city) &&
    Number.isInteger(trip.city.zoom) &&
    trip.city.zoom >= 3 &&
    trip.city.zoom <= 19 &&
    dates.every((d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && new Date(d).toISOString().slice(0, 10) === d) &&
    Number.isInteger(trip.day) &&
    trip.day >= 0 &&
    trip.day < n &&
    n <= 90 &&
    Array.isArray(trip.days) &&
    trip.days.length === n &&
    trip.days.every((d) => Array.isArray(d) && d.every(validPoint)) &&
    Array.isArray(trip.hotels) &&
    [trip.arrival, trip.departure, ...trip.hotels].every((p) => !p || validPoint(p))
  )
}
async function restore(file) {
  if (!file) return
  try {
    if (file.size > 6000000) throw Error()
    const data = JSON.parse(await file.text())
    if (data.roam !== 1 || !Array.isArray(data.trips) || !data.trips.every(validate)) throw Error()
    const trips = readTrips()
    const added = data.trips.filter((t) => !trips.some((other) => other.id === t.id))
    if (!added.length) {
      toast('没有新旅行')
      return
    }
    saveTrips([...added, ...trips])
  } catch {
    toast('无法读取备份文件')
  }
}
// A local equirectangular projection keeps the itinerary to scale at city distances.
// Each day starts its own path, including trips that cross the antimeridian.
function thumbnail(trip, wide) {
  const w = wide ? 320 : 160
  const h = wide ? 132 : 108
  const cos = Math.max(0.01, Math.cos((trip.city.lat * Math.PI) / 180))
  const project = ({ lat, lon, visited }) => ({
    x: (((lon - trip.city.lon + 540) % 360) - 180) * cos,
    y: trip.city.lat - lat,
    visited,
  })
  const days = trip.days.map((day) => day.map(project))
  const points = days.flat()
  const bounds = points.reduce(
    (box, p) => ({
      left: Math.min(box.left, p.x),
      right: Math.max(box.right, p.x),
      top: Math.min(box.top, p.y),
      bottom: Math.max(box.bottom, p.y),
    }),
    { left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity },
  )
  const { left, right, top, bottom } = bounds
  const scale = points.length
    ? Math.min((w - 42) / Math.max(right - left, 0.002), (h - 32) / Math.max(bottom - top, 0.002))
    : 750
  const cx = points.length ? (left + right) / 2 : 0
  const cy = points.length ? (top + bottom) / 2 : 0
  const x = (p) => (w / 2 + (p.x - cx) * scale).toFixed(1)
  const y = (p) => (h / 2 + (p.y - cy) * scale).toFixed(1)
  const path = days
    .map((day) => day.map((p, i) => (i ? 'L' : 'M') + x(p) + ' ' + y(p)).join(''))
    .join('')
  const stops = new Map()
  for (const p of points) {
    const key = x(p) + '/' + y(p)
    if (!stops.get(key)?.visited) stops.set(key, p)
  }
  // Align the graticule with geographic coordinates rather than the card edges.
  function grid(center, units, length, line) {
    const step = 2 ** Math.round(Math.log2(18 / units)) * units
    const origin = length / 2 - center * units
    let d = ''
    for (let n = ((origin % step) + step) % step; n < length; n += step) d += line(n.toFixed(1))
    return d
  }
  const meridians = grid(trip.city.lon + cx / cos, scale * cos, w, (n) => 'M' + n + ' 0V' + h)
  const parallels = grid(cy - trip.city.lat, scale, h, (n) => 'M0 ' + n + 'H' + w)
  return `<svg class="trip-trace" viewBox="0 0 ${w} ${h}" aria-hidden="true" fill="none">
    <path d="${meridians + parallels}" stroke="#d4e0da" stroke-width=".55"/>
    ${
      points.length
        ? `<path d="${path}" stroke="#ce674d" stroke-linejoin="round" stroke-width="1.6"/>`
        : `<circle cx="${w / 2}" cy="${h / 2}" r="8" stroke="#96b1a8"/><circle cx="${w / 2}" cy="${h / 2}" r="2" fill="#72998c"/>`
    }
    ${[...stops.values()].map((p) => `<circle cx="${x(p)}" cy="${y(p)}" r="2.7" stroke="#bf583e" stroke-width="1.25" fill="${p.visited ? '#bf583e' : '#fff'}"/>`).join('')}
  </svg>`
}

function tripCard(t, i, wide) {
  const date = t.start.replaceAll('-', '.')
  const end = t.end.slice(t.end.slice(0, 4) === t.start.slice(0, 4) ? 5 : 0).replaceAll('-', '.')
  const visited = t.days.flat().filter((p) => p.visited).length
  const label = typeof t.city.en === 'string' ? t.city.en : ''
  return `<article>
    <button class="choice" data-i="${i}">
      ${thumbnail(t, wide)}
      <span class="trip-city">${esc(t.city.name)}${label && label !== t.city.name && (wide || t.city.name.length + label.length * 0.6 < 9.5) ? `<em>${esc(label)}</em>` : ''}</span>
      <small>${esc(date)}${t.start === t.end ? '' : ' – ' + esc(end)}</small>
      <small>${visited} 处打卡</small>
    </button>
    ${btn('delete-' + i, 'Trash2', '删除旅行', 'trip-delete')}
  </article>`
}
export function library(open, deleted) {
  const trips = readTrips()
  dialog(
    '我的旅行',
    `<div class="trip-archive">${
      trips.map((t, i) => tripCard(t, i, trips.length === 1)).join('') ||
      '<p class="empty">还没有旅行记录</p>'
    }</div>
    <div class="archive-files">
      <small>保存在此浏览器</small>
      <button data-act="restore" aria-label="导入备份">${icon('Upload', 15)}导入</button>
      ${trips.length ? `<button data-act="backup" aria-label="导出备份">${icon('Download', 15)}导出</button>` : ''}
      <input type="file" hidden accept=".json">
    </div>`,
  )
  if (trips.length) $('[data-act=backup]', modal).onclick = () => download(trips)
  const input = $('input', modal)
  $('[data-act=restore]', modal).onclick = () => input.click()
  input.onchange = async () => {
    modal.close()
    await restore(input.files[0])
    if ($('#toast').hidden) library(open, deleted)
  }
  for (const b of modal.querySelectorAll('[data-i]')) b.onclick = () => open(trips[b.dataset.i])
  for (const b of modal.querySelectorAll('[data-act^=delete]'))
    b.onclick = () => {
      const i = Number(b.dataset.act.split('-')[1])
      dialog(
        '删除这次旅行？',
        `<p>${esc(trips[i].city.name)} · ${esc(trips[i].start)}</p><button class="primary">确认删除</button>`,
      )
      $('.primary', modal).onclick = () => {
        trips.splice(i, 1)
        saveTrips(trips)
        deleted()
        library(open, deleted)
      }
    }
}
