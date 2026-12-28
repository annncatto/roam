import { importTrip } from './trip-import'
import { readTrips, saveTrips, persist, storagePending } from './storage'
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

async function restore(file) {
  if (!file) return
  try {
    if (file.size > 6000000) throw Error()
    const data = JSON.parse(await file.text())
    if (data.roam !== 1 || !Array.isArray(data.trips)) throw Error()
    const trips = readTrips()
    const valid = data.trips.map((t) => importTrip(t))
    if (valid.some((t) => !t)) throw Error()
    const added = valid.filter((t) => !trips.some((other) => other.id === t.id))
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
  const tracks = trip.tracks || []
  // Keep archive previews small even for a full day on the road.
  const lines = tracks
    .flatMap((t) => t.segments)
    .map((line) => {
      const step = Math.ceil(line.length / 180)
      return line
        .filter((_, i) => i % step === 0 || i === line.length - 1)
        .map(([lat, lon]) => project({ lat, lon }))
    })
  const dots = [...days.flat(), ...tracks.flatMap((t) => t.marks.map(project))]
  const points = [...dots, ...lines.flat()]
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
  const path = [...days, ...lines]
    .map((day) => day.map((p, i) => (i ? 'L' : 'M') + x(p) + ' ' + y(p)).join(''))
    .join('')
  const stops = new Map()
  for (const p of dots) {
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

function tripCard(t, i, wide, author) {
  const date = t.start.replaceAll('-', '.')
  const end = t.end.slice(t.end.slice(0, 4) === t.start.slice(0, 4) ? 5 : 0).replaceAll('-', '.')
  const visited = t.days.flat().filter((p) => p.visited).length
  const meters = t.tracks?.reduce((sum, t) => sum + t.meters, 0)
  const flags = t.tracks?.reduce((sum, t) => sum + t.marks.length, 0)
  const info =
    meters > 0
      ? meters < 1000
        ? Math.round(meters) + ' m'
        : (meters / 1000).toFixed(1) + ' km'
      : flags
        ? flags + ' 个标记'
        : author
          ? t.days.flat().length + ' 站'
          : visited + ' 处打卡'
  const name = author || t.source?.author
  const label = name ? '@' + name : t.city.en
  return `<article>
    <button class="choice" data-i="${i}">
      ${thumbnail(t, wide)}
      <span class="trip-city">${esc(t.city.name)}${label && label !== t.city.name && (name || wide || t.city.name.length + label.length * 0.6 < 9.5) ? `<em>${esc(label)}</em>` : ''}</span>
      <small>${esc(date)}${t.start === t.end ? '' : ' – ' + esc(end)}</small>
      <small>${info}</small>
    </button>
    ${author ? '' : btn('publish-' + i, 'Share2', '发布到 GitHub', 'trip-publish') + btn('delete-' + i, 'Trash2', '删除旅行', 'trip-delete')}
  </article>`
}
function message(err) {
  return err instanceof TypeError ? '连接 GitHub 失败，请稍后重试' : err.message || '加载失败，请重试'
}
function copyButton(button, text, field) {
  button.onclick = async () => {
    try {
      await navigator.clipboard.writeText(text)
      button.textContent = '已复制'
    } catch {
      field.hidden = false
      field.focus()
      field.select()
      button.textContent = '请手动复制'
    }
  }
}
async function publish(trip) {
  dialog('发布到 GitHub', '<p class="preparing">正在整理行程…</p>')
  const status = $('.preparing', modal)
  try {
    const { publication } = await import('./public-routes')
    const { source, notified, ...data } = trip
    const { url, body, copy } = await publication(data)
    if (!status.isConnected || !modal.open) return
    dialog(
      '公开这份旅行？',
      `<section class="publish">
      <strong>${esc(trip.city.name)} · ${trip.days.length} 天</strong>
      <p>所有人都能查看和复制日期、车站、住宿、笔记、标记和定位轨迹。关闭 Issue 后，GitHub 上仍有记录。</p>
      <p>${copy ? '复制路线，粘贴到 GitHub 正文后提交。' : '在 GitHub 确认提交后发布。'}后续修改只保存在本机。</p>
      ${copy ? '<button data-act="copy-body">复制路线</button><textarea hidden readonly aria-label="路线正文"></textarea>' : ''}
      <a class="primary" data-act="submit" href="${esc(url)}" target="_blank" rel="noopener noreferrer">前往 GitHub ${icon('ArrowRight', 17)}</a>
    </section>`,
    )
    if (copy) {
      const field = $('textarea', modal)
      field.value = body
      copyButton($('[data-act=copy-body]', modal), body, field)
    }
  } catch (err) {
    status.textContent = message(err)
  }
}
function detail(item, open, back) {
  const { trip, author, number, url } = item
  const existing = readTrips().find((t) => t.source?.number === number)
  const link = new URL(location.pathname, location.origin)
  link.searchParams.set('route', number)
  dialog(
    '公开路线',
    `<section class="route-detail">
    ${thumbnail(trip, true)}
    <h3>${esc(trip.city.name)} <a href="${esc(url)}" rel="noopener noreferrer" target="_blank">@${esc(author)}</a></h3>
    <small>${esc(trip.start)} · ${trip.days.length} 天${trip.tracks?.length ? ' · 含自驾记录' : ''}</small>
    <div class="route-stages">${trip.days.map((stops, i) => (stops.length ? `<p><b>D${i + 1}</b> ${esc(stops.map((p) => p.name).join(' → '))}</p>` : '')).join('')}</div>
    <div class="route-actions"><button data-act="public">${icon('ArrowLeft', 16)} 大家的路线</button><button data-act="copy-link">${icon('Share2', 15)} 复制链接</button></div>
    <input hidden readonly aria-label="路线链接" value="${esc(link.href)}">
    ${existing ? '<button data-act="open-route" class="primary">打开已有副本</button>' : ''}
    <button class="${existing ? 'again' : 'primary'}" data-act="copy-route">${existing ? '另存一份' : '存为副本并打开'}</button>
  </section>`,
  )
  $('[data-act=public]', modal).onclick = back
  copyButton($('[data-act=copy-link]', modal), link.href, $('input', modal))
  if (existing) $('[data-act=open-route]', modal).onclick = () => open(existing)
  $('[data-act=copy-route]', modal).onclick = () => {
    const copy = { ...trip, id: crypto.randomUUID(), source: { number, author } }
    if (persist(copy)) open(copy)
    else modal.close()
  }
}
export function library(open, deleted, issue) {
  let active
  function shell(remote, content) {
    active?.abort()
    dialog('我的旅行', content)
    const heading = $('.heading h2', modal)
    heading.innerHTML = `<button data-act="local" aria-pressed="${!remote}">我的旅行</button><button data-act="public" aria-pressed="${remote}">大家的路线</button>`
    $('[data-act=local]', heading).onclick = local
    $('[data-act=public]', heading).onclick = () => browse()
    modal.scrollTop = 0
  }
  async function browse(page = 1, number) {
    shell(true, '<div class="trip-archive"><p class="empty" role="status">读取中…</p></div>')
    const archive = $('.trip-archive', modal)
    const controller = (active = new AbortController())
    const close = () => controller.abort()
    modal.addEventListener('close', close, { once: true })
    const current = () => archive.isConnected && modal.open && !controller.signal.aborted
    try {
      const { listRoutes, getRoute } = await import('./public-routes')
      if (!current()) return
      const { items, more } = number
        ? { items: [await getRoute(number, controller.signal)] }
        : await listRoutes(page, controller.signal)
      if (!current()) return
      const rows = items
        .map((item) => ({ ...item, trip: importTrip(item.trip, true) }))
        .filter((item) => item.trip)
      const show = (item) => detail(item, open, () => browse(page))
      if (number) {
        if (!rows.length) throw Error('无法读取这条路线')
        return show(rows[0])
      }
      archive.innerHTML =
        rows.map((item, i) => tripCard(item.trip, i, rows.length === 1, item.author)).join('') ||
        `<p class="empty">${more || page > 1 ? '本页没有公开路线' : '暂无公开路线'}</p>`
      for (const b of archive.querySelectorAll('[data-i]')) b.onclick = () => show(rows[b.dataset.i])
      archive.insertAdjacentHTML(
        'afterend',
        `<div class="archive-files"><small>GitHub · 公开</small>${page > 1 ? btn('prev', 'ChevronLeft', '上一页') : ''}${more ? btn('next', 'ChevronRight', '下一页') : ''}<button data-act="refresh">刷新</button></div>`,
      )
      const prev = $('[data-act=prev]', modal),
        next = $('[data-act=next]', modal)
      if (prev) prev.onclick = () => browse(page - 1)
      if (next) next.onclick = () => browse(page + 1)
      $('[data-act=refresh]', modal).onclick = () => browse(page)
    } catch (err) {
      if (current()) {
        archive.innerHTML = `<p class="empty">${esc(message(err))}<button class="primary">重试</button></p>`
        $('.primary', archive).onclick = () => browse(page, number)
      }
    } finally {
      modal.removeEventListener('close', close)
    }
  }
  function local() {
    const trips = readTrips()
    shell(
      false,
      `<div class="trip-archive">${trips.map((t, i) => tripCard(t, i, trips.length === 1)).join('') || '<p class="empty">还没有旅行记录</p>'}</div>
    <div class="archive-files">
      <small>${storagePending() ? '未写入，请导出' : '保存在此浏览器'}</small>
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
      if ($('#toast').hidden) local()
    }
    for (const b of modal.querySelectorAll('[data-i]')) b.onclick = () => open(trips[b.dataset.i])
    for (const b of modal.querySelectorAll('[data-act^=publish-]'))
      b.onclick = () => publish(trips[b.dataset.act.split('-')[1]])
    for (const b of modal.querySelectorAll('[data-act^=delete-]'))
      b.onclick = () => {
        const i = Number(b.dataset.act.split('-')[1])
        dialog(
          '删除本机旅行？',
          `<p>${esc(trips[i].city.name)} · ${esc(trips[i].start)}</p><button class="primary">确认删除</button>`,
        )
        $('.primary', modal).onclick = () => {
          const id = trips[i].id
          saveTrips(readTrips().filter((t) => t.id !== id))
          deleted()
          local()
        }
      }
  }
  if (issue) browse(1, issue)
  else local()
}
