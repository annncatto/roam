import { loadBoundary } from './boundary'
import { homeRoutes } from './home-routes'
import wordmark from './wordmark.svg?raw'
import { themePicker } from './theme'
import './style.css'
import './atlas.css'
import { loadCities, searchCities } from './cities'
import { $, icon, esc, dialog, modal, toast, btn } from './ui'
for (const el of document.querySelectorAll('[data-icon]')) el.outerHTML = icon(el.dataset.icon)
$('.about').insertAdjacentHTML('afterend', btn('theme', 'Layers', '地图样式', 'capsule style-picker'))
$('.style-picker').onclick = themePicker
$('.brand').innerHTML = wordmark
const box = $('#destination'),
  input = $('input', box),
  results = $('.results'),
  clear = $('button', box)
let cities = __FEATURED_CITIES__,
  shown = [],
  selected = 0,
  request,
  timer,
  planning = false
// Touch phones keep the same map when rotated. Narrow windows get it too.
const phone = matchMedia(
  '(max-width: 700px), (max-width: 1000px) and (max-height: 530px) and (pointer: coarse)',
)
let home, flat
async function mountMap() {
  if (planning) return
  home?.dispose()
  home = null
  $('#pins').replaceChildren()
  const mobile = phone.matches
  flat = mobile
  $('#globe').classList.toggle('flat', mobile)
  $('.sunrise').hidden = true
  try {
    const { initMap } = await (mobile ? import('./atlas') : import('./globe'))
    if (planning || home || flat !== mobile) return
    home = initMap(selectCity, list, expandAtlas)
    home.setCities(cities)
  } catch (error) {
    console.error(error)
    toast('世界地图加载失败，仍可搜索城市')
  }
}
phone.onchange = mountMap
mountMap()
let allCities
function expandAtlas() {
  allCities ??= loadCities()
    .then((rows) => {
      cities = rows
      home?.setCities(rows)
    })
    .catch(() => {
      allCities = null
      toast('城市加载失败，请刷新重试')
    })
  return allCities
}
function list(rows) {
  shown = rows.slice(0, 5)
  selected = 0
  results.innerHTML =
    shown
      .map(
        (c, i) =>
          `<button data-i="${i}" class="${i ? '' : 'on'}"><b>${esc(c.code)}</b><span>${esc(c.name)} <small>${esc(c.name === c.en ? '' : c.en)}</small></span><small>${esc(c.country)}</small></button>`,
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
$('#random').onclick = async (e) => {
  const button = e.currentTarget
  button.classList.add('rolling')
  setTimeout(() => button.classList.remove('rolling'), 850)
  await expandAtlas()
  if (planning || !cities.length) return
  const city = cities[Math.floor(Math.random() * cities.length)]
  if (!home || flat) return selectCity(city)
  home.travel(city.lon, city.lat, 1.45, () => selectCity(city))
}
let clean
async function selectCity(city, trip) {
  if (planning) return
  planning = true
  reset()
  modal.close()
  const moving = !!home && !flat && !trip && !matchMedia('(prefers-reduced-motion: reduce)').matches
  if (moving) document.body.classList.add('depart')
  // Stop the globe independently of the planner download, even on a slow network.
  const flight = (moving ? home.land(city) : Promise.resolve()).then(() => home?.pause())
  try {
    const outline = loadBoundary(city)
    const { openPlanner } = await import('./planner')
    const planner = $('#planner')
    // A tap that skips descent must not select a marker behind the clouds.
    planner.inert = moving
    planner.hidden = false
    clean = openPlanner(city, trip, goHome, showTrips, outline)
    await flight
    planner.inert = false
    $('#globe').hidden = true
    document.body.classList.remove('depart')
  } catch (err) {
    console.error(err)
    await flight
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
  refreshRoutes()
  if (!home || flat !== phone.matches) return mountMap()
  home.resume()
  if (!flat) home.travel()
}
async function showTrips(issue) {
  const { library } = await import('./library')

  library(
    (trip) => {
      if (planning) {
        clean?.()
        clean = null
        planning = false
      }
      selectCity(trip.city, trip)
    },
    () => {
      if (planning) goHome()
    },
    issue,
  )
}
$('.trips').onclick = () => showTrips()
const refreshRoutes = homeRoutes(showTrips)
const routeNumber = new URLSearchParams(location.search).get('route')
if (/^[1-9]\d{0,12}$/.test(routeNumber)) showTrips(Number(routeNumber))
$('.about').onclick = () =>
  dialog(
    'Yaoye',
    `<p>旅行自动保存在此浏览器。发布到 GitHub 后，所有人都能查看和保存副本。</p><br><small><a href="https://science.nasa.gov/earth/earth-observatory/blue-marble-next-generation/" target="_blank">NASA Blue Marble</a><br><a href="https://layercake.openstreetmap.us/layers/boundaries/" target="_blank">市界 · OpenStreetMap US Layercake</a><br>Natural Earth · <a href="https://www.geonames.org/" target="_blank">GeoNames</a> · Open-Meteo · Wikipedia<br>OpenFreeMap · OpenMapTiles · <a href="https://www.openstreetmap.org/copyright" target="_blank">© OpenStreetMap contributors</a></small>`,
  )
