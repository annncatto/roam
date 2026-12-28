import { readTrips, saveTrips } from './storage'
import { $, btn, dialog, modal, esc, flag, toast } from './ui'

function download(trips) {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify({ roam: 1, trips })], { type: 'application/json' }),
  )
  const a = document.createElement('a')
  a.href = url
  a.download = 'Roam-' + new Date().toISOString().slice(0, 10) + '.json'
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
export function library(open, deleted) {
  const trips = readTrips()
  dialog(
    '我的旅行',
    trips
      .map(
        (t, i) =>
          `<div class="row"><button class="choice" data-i="${i}"><b>${flag(t.city.code)}</b><span>${esc(t.city.name)}<br><small>${esc(t.start)} → ${esc(t.end)}</small></span><small>${t.days.flat().filter((p) => p.visited).length} 处打卡</small></button>${btn('delete-' + i, 'Trash2', '删除旅行')}</div>`,
      )
      .join('') || '<p class="empty">还没有旅行记录</p>',
  )
  modal.insertAdjacentHTML(
    'beforeend',
    `<div class="row backups"><small>保存在此浏览器</small>${btn('restore', 'Upload', '导入备份')}${trips.length ? btn('backup', 'Download', '导出备份') : ''}<input type="file" hidden accept=".json"></div>`,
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
