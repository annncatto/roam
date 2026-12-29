import { routeShape } from './route-shape'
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
function thumbnail(trip, wide) {
  const w = wide ? 320 : 160
  const h = wide ? 132 : 108
  const { cos, cx, cy, scale, x, y, paths, stops } = routeShape(trip, w, h)
  const path = paths
    .map((day) => day.map((p, i) => (i ? 'L' : 'M') + x(p) + ' ' + y(p)).join(''))
    .join('')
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
      path || stops.length
        ? `<path d="${path}" stroke="#ce674d" stroke-linejoin="round" stroke-width="1.6"/>`
        : `<circle cx="${w / 2}" cy="${h / 2}" r="8" stroke="#96b1a8"/><circle cx="${w / 2}" cy="${h / 2}" r="2" fill="#72998c"/>`
    }
    ${stops.map((p) => `<circle cx="${x(p)}" cy="${y(p)}" r="2.7" stroke="#bf583e" stroke-width="1.25" fill="${p.visited ? '#bf583e' : '#fff'}"/>`).join('')}
  </svg>`
}

function tripCard(t, i, wide, item) {
  const author = item?.author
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
    <button class="choice" ${item ? 'data-issue="' + item.number + '"' : 'data-i="' + i + '"'}>
      ${thumbnail(t, wide)}
      <span class="trip-city">${esc(t.city.name)}${label && label !== t.city.name && (name || wide || t.city.name.length + label.length * 0.6 < 9.5) ? `<em>${esc(label)}</em>` : ''}</span>
      <small>${esc(date)}${t.start === t.end ? '' : ' – ' + esc(end)}</small>
      <small>${info}</small>
    </button>
    ${!author && t.source ? btn('source-' + t.source.number, 'Earth', '查看公开原件', 'trip-source') : ''}
    ${author ? '' : btn('publish-' + i, 'Share2', '分享路线', 'trip-publish') + btn('delete-' + i, 'Trash2', '删除旅行', 'trip-delete')}
  </article>`
}
function message(err) {
  return err instanceof TypeError ? '连接失败，请稍后重试' : err.message || '加载失败，请重试'
}
function copyButton(button, text, field, copied = () => {}) {
  field.oncopy = () => {
    if (field.selectionStart === 0 && field.selectionEnd === text.length) copied()
  }
  button.onclick = async () => {
    try {
      await navigator.clipboard.writeText(text)
      button.textContent = '已复制'
      copied()
    } catch {
      field.hidden = false
      field.focus()
      field.select()
      button.textContent = '请手动复制全文'
    }
  }
}
function sharingSummary(trip) {
  const places = trip.days.flat()
  const fields = ['日期', '地点']
  if (places.some((p) => p.kind === 'station')) fields.push('车站')
  if (places.some((p) => p.kind === 'hotel')) fields.push('住宿')
  if (places.some((p) => p.time)) fields.push('到发时间')
  if (places.some((p) => p.note)) fields.push('笔记')
  if (places.some((p) => p.visited)) fields.push('打卡')
  if (trip.tracks?.length) fields.push('标记和定位轨迹')
  return `<strong>${esc(trip.city.name)} · ${trip.days.length} 天 · ${places.length} 站</strong>
    <p>公开后，所有人都可以查看和复制这份行程，包含${fields.join('、')}。后续修改只保存在本机。</p>`
}
function submitGuest(data, send) {
  dialog(
    '分享给大家',
    `<section class="publish">
    ${sharingSummary(data)}
    <p>匿名投稿，审核通过后会展示在首页。</p>
    <p role="status"></p>
    <button class="primary" data-act="submit">提交路线 ${icon('ArrowRight', 17)}</button>
  </section>`,
  )
  const button = $('[data-act=submit]', modal)
  const status = $('[role=status]', modal)
  button.onclick = async () => {
    button.disabled = true
    button.textContent = '提交中…'
    status.textContent = ''
    try {
      await send(__YAOYE_INBOX__, data)
      if (!button.isConnected || !modal.open) return
      dialog(
        '已收到你的路线',
        `<section class="publish">
        <strong>${esc(data.city.name)} · 待审核</strong>
        <p>谢谢分享！审核通过后，大家就能在首页看到这条路线。</p>
        <button class="primary" data-act="done">完成</button></section>`,
      )
      $('[data-act=done]', modal).onclick = () => modal.close()
    } catch (err) {
      status.textContent = err.constructor === Error ? err.message : '未能确认收件，请稍后重试'
      button.textContent = '重新提交'
      button.disabled = false
    }
  }
}
function submitGitHub(trip, { url, body, copy }) {
  dialog(
    '分享给大家',
    `<section class="publish">
      ${sharingSummary(trip)}
      <p>${copy ? '先复制路线，到 GitHub 粘贴到正文，保留标题并提交。' : '登录 GitHub，保留预填的标题和正文，提交 Issue。'}通过校验的路线将公开存档。发布成功后自动关闭 Issue。</p>
      <button data-act="copy-body">${copy ? '复制路线' : '复制正文'}</button>
      <textarea hidden readonly aria-label="路线正文"></textarea>
      <a class="primary" data-act="submit" target="_blank" rel="noopener noreferrer">前往 GitHub ${icon('ArrowRight', 17)}</a>
    </section>`,
  )
  const link = $('[data-act=submit]', modal)
  const field = $('textarea', modal)
  field.value = body
  const enable = () => {
    link.href = url
    link.removeAttribute('aria-disabled')
  }
  if (copy) link.setAttribute('aria-disabled', 'true')
  else enable()
  copyButton($('[data-act=copy-body]', modal), body, field, enable)
}
async function publish(trip) {
  dialog('分享给大家', '<p class="preparing">正在整理行程…</p>')
  const status = $('.preparing', modal)
  try {
    const { publication, currentTrip } = await import('./public-routes')
    if (trip.days.some((day) => day.length > 300)) throw Error('每天最多可分享 300 个地点')
    const data = importTrip(currentTrip(trip), true)
    if (!data) throw Error('请检查行程的日期和地点')
    if (!data.days.some((day) => day.length)) throw Error('请先在行程中添加地点')
    if (__YAOYE_INBOX__) {
      const { submitRoute } = await import('./inbox')
      data.id = 'guest'
      data.day = 0
      if (status.isConnected && modal.open) submitGuest(data, submitRoute)
      return
    }
    const draft = await publication(data)
    if (status.isConnected && modal.open) submitGitHub(data, draft)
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
    <h3>${esc(trip.city.name)} ${url ? `<a href="${esc(url)}" rel="noopener noreferrer" target="_blank">@${esc(author)}</a>` : '<small>匿名投稿</small>'}</h3>
    <small>${esc(trip.start)} · ${trip.days.length} 天${trip.tracks?.length ? ' · 含自驾记录' : ''}</small>
    <div class="route-stages">${trip.days.map((stops, i) => (stops.length ? `<p><b>D${i + 1}</b> ${esc(stops.map((p) => p.name).join(' → '))}</p>` : '')).join('')}</div>
    <div class="route-actions"><button data-act="local">${icon('ArrowLeft', 16)} 我的旅行</button><button data-act="copy-link">${icon('Share2', 15)} 复制链接</button></div>
    <input hidden readonly aria-label="路线链接" value="${esc(link.href)}">
    ${existing ? '<button data-act="open-route" class="primary">打开已有副本</button>' : ''}
    <button class="${existing ? 'again' : 'primary'}" data-act="copy-route">${existing ? '另存一份' : '存为副本并打开'}</button>
  </section>`,
  )
  $('[data-act=local]', modal).onclick = back
  copyButton($('[data-act=copy-link]', modal), link.href, $('input', modal))
  if (existing) $('[data-act=open-route]', modal).onclick = () => open(existing)
  $('[data-act=copy-route]', modal).onclick = () => {
    const copy = { ...trip, id: crypto.randomUUID(), source: { number, author } }
    if (persist(copy)) open(copy)
    else modal.close()
  }
}
export function library(open, deleted, issue) {
  function show(item) {
    if (!item?.trip) return
    detail(item, open, () => library(open, deleted))
  }
  function parse(item) {
    return { ...item, trip: importTrip(item.trip, true) }
  }
  const trips = issue ? [] : readTrips()
  const renderLocal = () => trips.map((t, i) => tripCard(t, i, trips.length === 1)).join('')
  dialog(
    issue ? '公开路线' : '我的旅行',
    `
    <div class="trip-archive">${renderLocal()}</div>
    <p class="archive-state" role="status"></p>
    <div class="archive-files" ${issue ? 'hidden' : ''}>
      <small>${storagePending() ? '未写入，请导出' : trips.length ? '本机 · ' + trips.length : ''}</small>
      <button data-act="restore" aria-label="导入备份">${icon('Upload', 15)}导入</button>
      ${trips.length ? `<button data-act="backup" aria-label="导出备份">${icon('Download', 15)}导出</button>` : ''}
      <input type="file" hidden accept=".json">
    </div>`,
  )
  const archive = $('.trip-archive', modal),
    status = $('.archive-state', modal)
  const controller = new AbortController()
  const current = () => modal.open && archive.isConnected && !controller.signal.aborted
  modal.addEventListener('close', () => controller.abort(), { once: true })
  const reopen = () => library(open, deleted)
  if (trips.length) $('[data-act=backup]', modal).onclick = () => download(readTrips())
  const input = $('input', modal)
  $('[data-act=restore]', modal).onclick = () => input.click()
  input.onchange = async () => {
    modal.close()
    await restore(input.files[0])
    if ($('#toast').hidden) reopen()
  }
  let items = []
  archive.onclick = (e) => {
    const b = e.target.closest('button')
    if (!b) return
    if (b.dataset.i !== undefined) return open(trips[b.dataset.i])
    if (b.dataset.issue) return show(items.find((item) => item.number === +b.dataset.issue))
    const [act, id] = b.dataset.act.split('-')
    if (act === 'source') return library(open, deleted, Number(id))
    const t = trips[id]
    if (act === 'publish') return publish(t)
    if (act === 'delete') {
      dialog(
        '删除本机旅行？',
        `<p>${esc(t.city.name)} · ${esc(t.start)}</p><button class="primary">确认删除</button>`,
      )
      $('.primary', modal).onclick = () => {
        saveTrips(readTrips().filter((trip) => trip.id !== t.id))
        deleted()
        reopen()
      }
    }
  }
  async function load() {
    if (!trips.length || issue) status.textContent = '读取中…'
    try {
      const { getRoute, listRoutes } = await import('./public-routes')
      if (!current()) return
      if (issue) {
        const item = parse(await getRoute(issue, controller.signal))
        if (!item.trip) throw Error('无法读取这条路线')
        if (current()) show(item)
        return
      }
      const sources = new Set(trips.map((t) => t.source?.number))
      const rows = await listRoutes(controller.signal)
      if (!current()) return
      items = rows
        .filter((row) => !sources.has(row.number))
        .map(parse)
        .filter((row) => row.trip)
      const count = trips.length + items.length
      if (items.length) {
        if (trips.length === 1) $('.trip-trace', archive).outerHTML = thumbnail(trips[0], false)
        archive.insertAdjacentHTML(
          'beforeend',
          items.map((item, i) => tripCard(item.trip, i, count === 1, item)).join(''),
        )
        if (!storagePending())
          $('.archive-files small', modal).textContent = [
            trips.length ? '本机 ' + trips.length : '',
            '公开 ' + items.length,
          ]
            .filter(Boolean)
            .join(' · ')
      }
      status.textContent = count ? '' : '还没有旅行记录'
    } catch (err) {
      if (!current()) return
      status.textContent = issue ? message(err) : '公开路线暂不可用'
      status.insertAdjacentHTML('beforeend', '<button>重试</button>')
      $('button', status).onclick = () => library(open, deleted, issue)
    }
  }
  load()
}
