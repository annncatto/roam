import { themePicker } from './theme'
import './style.css'
import { initGlobe } from './globe'
import { loadCities, searchCities } from './cities'
import { $, icon, esc, flag, dialog, modal, toast, btn } from './ui'
import { library } from './library'
for (const el of document.querySelectorAll('[data-icon]')) el.outerHTML = icon(el.dataset.icon)
$('.about').insertAdjacentHTML('afterend', btn('theme', 'Layers', '地图样式', 'capsule style-picker'))
$('.style-picker').onclick = themePicker
const sky = $('#sky')
sky.innerHTML =
  [
    [11, 54, 11],
    [81, 27, 13],
    [91, 66, 6],
    [22, 80, 9],
  ]
    .map(
      ([x, y, s], i) =>
        `<img alt="" src="./cloud.svg" style="left:${x}%;top:${y}%;width:${s}vw;animation-delay:-${i * 4}s">`,
    )
    .join('') +
  [
    [8, 66, 20],
    [20, 17, 25],
    [88, 43, 29],
    [76, 86, 21],
    [29, 73, 16],
    [72, 13, 17],
    [32, 28, 15],
    [94, 18, 12],
    [15, 59, 12],
    [66, 92, 12],
  ]
    .map(
      ([x, y, s]) =>
        `<svg viewBox="0 0 32 32" width="${s}" style="left:${x}%;top:${y}%"><path d="M16 2Q17 15 30 16 17 17 16 30 15 17 2 16 15 15 16 2Z" fill="#ffdb24" stroke="#213a50" stroke-width="2.2" stroke-linejoin="round"/></svg>`,
    )
    .join('')
const globe = initGlobe(selectCity, list)
const box = $('#destination'),
  input = $('input', box),
  results = $('.results'),
  clear = $('button', box)
let cities = [],
  shown = [],
  selected = 0,
  request,
  timer,
  planning = false
loadCities()
  .then((list) => {
    cities = list
    globe.setCities(cities)
  })
  .catch(() => toast('城市加载失败，请刷新重试'))
function list(rows) {
  shown = rows.slice(0, 5)
  selected = 0
  results.innerHTML =
    shown
      .map(
        (c, i) =>
          `<button data-i="${i}" class="${i ? '' : 'on'}"><b>${flag(c.code)}</b><span>${esc(c.name)} <small>${esc(c.name === c.en ? '' : c.en)}</small></span><small>${esc(c.country)}</small></button>`,
      )
      .join('') || '<div class="empty">没有找到城市</div>'
  results.hidden = false
}
function hide() {
  request?.abort()
  clearTimeout(timer)
  results.hidden = true
  input.blur()
}
function reset() {
  input.value = ''
  clear.hidden = true
  $('kbd', box).hidden = false
  hide()
}
function lookup() {
  clearTimeout(timer)
  request?.abort()
  const q = input.value.trim()
  clear.hidden = !q
  $('kbd', box).hidden = !!q
  if (!q) return list(cities.slice(0, 5))
  shown = []
  results.hidden = false
  results.innerHTML = '<div class="empty">搜索中…</div>'
  const ctrl = (request = new AbortController())
  async function search() {
    const rows = await searchCities(q, ctrl.signal).catch(() => [])
    if (!ctrl.signal.aborted) list(rows)
  }
  timer = setTimeout(search, 140)
}
input.oninput = lookup
input.onfocus = lookup
clear.onclick = () => {
  reset()
  input.focus()
}
input.onkeydown = (e) => {
  if (['ArrowUp', 'ArrowDown'].includes(e.key) && shown.length) {
    e.preventDefault()
    selected = (selected + (e.key === 'ArrowUp' ? -1 : 1) + shown.length) % shown.length
    Array.from(results.children).forEach((b, i) => b.classList.toggle('on', i === selected))
  }
}
$('form', box).onsubmit = async (e) => {
  e.preventDefault()
  if (shown[selected]) return selectCity(shown[selected])
  const q = input.value.trim()
  if (q) {
    clearTimeout(timer)
    request?.abort()
    const ctrl = (request = new AbortController())
    const rows = await searchCities(q, ctrl.signal).catch(() => [])
    if (!ctrl.signal.aborted) rows.length ? selectCity(rows[0]) : list([])
  }
}
results.onclick = (e) => {
  const b = e.target.closest('button')
  if (b) selectCity(shown[b.dataset.i])
}
document.addEventListener('pointerdown', (e) => {
  if (!box.contains(e.target)) hide()
})
document.addEventListener('keydown', (e) => {
  if (planning || modal.open) return
  if (e.key === 'Escape') hide()
  if (e.key === '/' && document.activeElement !== input) {
    e.preventDefault()
    input.focus()
  }
})
$('#random').onclick = (e) => {
  if (!cities.length) return
  const city = cities[Math.floor(Math.random() * Math.min(45, cities.length))]
  const button = e.currentTarget
  button.classList.add('rolling')
  setTimeout(() => button.classList.remove('rolling'), 850)
  globe.travel(city.lon, city.lat, 1.45, () => selectCity(city))
}
let clean
async function selectCity(city, trip) {
  if (planning) return
  planning = true
  reset()
  modal.close()
  try {
    const loading = import('./planner')
    if (!trip && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      document.body.classList.add('depart')
      globe.travel(city.lon, city.lat, 2.5)
      await new Promise((done) => setTimeout(done, 510))
    }
    const { openPlanner } = await loading
    document.body.classList.remove('depart')
    globe.pause()
    $('#globe').hidden = true
    $('#planner').hidden = false
    clean = openPlanner(city, trip, goHome, showTrips)
  } catch (err) {
    console.error(err)
    goHome()
    toast('地图加载失败，请重试')
  }
}
function goHome() {
  document.body.classList.remove('depart')
  clean?.()
  clean = null
  planning = false
  $('#planner').hidden = true
  $('#globe').hidden = false
  globe.resume()
  globe.travel()
}
function showTrips() {
  library(
    (trip) => {
      if (planning) goHome()
      selectCity(trip.city, trip)
    },
    () => {
      if (planning) goHome()
    },
  )
}
$('.trips').onclick = showTrips
$('.about').onclick = () =>
  dialog(
    'Roam',
    `<p>旅行和打卡记录保存在当前浏览器。</p><br><small>Natural Earth · <a href="https://www.geonames.org/" target="_blank">GeoNames</a> · Open-Meteo · Wikipedia<br>OpenFreeMap · OpenMapTiles · <a href="https://www.openstreetmap.org/copyright" target="_blank">© OpenStreetMap contributors</a></small>`,
  )
