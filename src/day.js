import { scene } from './scene'
import { mileage, viewButton } from './mileage'
import { btn, esc, icon, dialog, modal, $ } from './ui'
import { advance, short, options, modes, totals } from './itinerary'
const distance = (km) => (km < 1 ? Math.round(km * 100) * 10 + ' m' : km.toFixed(1) + ' km')
function dayProgress(route, segments) {
  const { km, minutes } = totals(segments)
  const count = route.filter((p) => p.visited).length
  return `<div class="day-progress" aria-label="打卡 ${count} / ${route.length}"><span class="day-count">${icon('Check', 15)}<b>${count}</b>/${route.length}</span>
  ${minutes ? `<span class="day-estimate">${distance(km)} · 约 ${minutes} 分</span>` : ''}</div>`
}
function stopSymbol(p) {
  if (p.kind === 'hotel' || p.anchor === 'hotel') return 'BedDouble'
  if (p.kind === 'station') return /机场|空港|airport/i.test(p.name) ? 'Luggage' : 'TrainFront'
  if (/山|公园|海|湖|峰|谷|森林|河/.test(p.name)) return 'hills'
  return 'city'
}
function stopLine(p, i, target, focus = false, pair = false) {
  const time = /^([01]\d|2[0-3]):[0-5]\d$/.test(p.time) ? p.time : ''
  const check = p.visited ? '取消打卡' : '打卡'
  return `<div class="row stop-line${target ? ' target' : ''}" data-stop="${i}" ${target && !pair ? 'aria-current="step"' : ''}>
 ${target ? scene(stopSymbol(p)) : ''}
 <button class="seq ${focus ? 'focused' : ''} ${p.visited ? 'visited' : ''}" data-act="visit-${i}" title="${check}" aria-label="${check}，${esc(p.name)}" aria-pressed="${!!p.visited}">${p.visited ? icon('Check', 19) : i + 1}</button>
 <button class="stop-detail" aria-label="${pair ? (target ? '更换终点，' : '更换起点，') : ''}${target && !pair ? '下一站，' : ''}${esc(p.name)}${time ? '，' + time : ''}${pair ? '' : '，旅行记录'}" data-act="${pair ? 'endpoint' : 'note'}-${i}">
   <strong><span>${esc(p.name)}</span>${time ? '<time>' + time + '</time>' : ''}${pair ? icon('ChevronDown', 14) : ''}</strong>${p.note ? '<small>' + esc(p.note) + '</small>' : ''}
 </button>
 ${pair ? '' : btn('drag-' + i, 'GripVertical', '调整顺序', 'round drag')}</div>`
}
function legButton(leg, i) {
  if (!leg?.minutes) return ''
  const label = leg.label || modes[leg.mode][1]
  return `<button class="leg" data-act="leg-${i}" aria-label="${esc(label)}，${distance(leg.km)}，约 ${leg.minutes} 分钟，查看路线和交通方式" title="查看路线 · ${esc(label)}" aria-expanded="false">${icon(leg.road ? 'Route' : modes[leg.mode][0], 15)}<span>${distance(leg.km)}</span><small>约 ${leg.minutes} 分</small></button>`
}
function pairView(route, { start, end, leg, preview }, network) {
  const previous = !preview && start ? btn('leg-' + start, 'ArrowLeft', '上一段') : '<span></span>'
  const next =
    !preview && end + 1 < route.length
      ? btn('leg-' + (end + 1), 'ArrowRight', '下一段')
      : '<span></span>'
  return `<section class="pair-card">
   ${stopLine(route[start], start, false, false, true)}
   <div class="pair-meta">
    <span class="leg-info" aria-live="polite">${legInfo(leg, preview)}</span>
   </div>
   ${stopLine(route[end], end, true, true, true)}
   ${modeChoices(route[start], route[end], leg, network, preview)}
  </section>
  <nav class="pair-nav">${previous}<button data-act="back" aria-expanded="true">${icon('Route', 16)}全部地点</button>${next}</nav>`
}
function legInfo(leg, preview) {
  const label = leg.road !== false && !leg.path ? '仅示意' : leg.label || ''
  return `${icon(leg.road ? 'Route' : modes[leg.mode][0], 15)}${preview ? '<small>预览</small>' : ''}${label ? '<span title="' + esc(label) + '">' + esc(label) + '</span>' : ''}<b>${distance(leg.km)}</b>`
}
export function chooseEndpoint(route, pair, selectingStart, choose) {
  const other = selectingStart ? pair.end : pair.start
  const selected = selectingStart ? pair.start : pair.end
  dialog(
    selectingStart ? '起点' : '终点',
    route
      .map(
        (p, i) =>
          `<button class="choice" data-endpoint="${i}"><b>${i + 1}</b><span>${esc(p.name)}</span>${i === selected ? icon('Check', 16) : ''}</button>`,
      )
      .join(''),
  )
  for (const option of modal.querySelectorAll('[data-endpoint]'))
    option.onclick = () => {
      modal.close()
      const i = Number(option.dataset.endpoint)
      if (i === other) choose(pair.end, pair.start)
      else if (i !== selected) choose(selectingStart ? i : other, selectingStart ? other : i)
    }
}
export function refreshLeg(body, route, segments, pair, index) {
  if (pair) {
    const info = $('.leg-info', body)
    if (!info) return
    info.innerHTML = legInfo(pair.leg, pair.preview)
    const active = $('.mode-choices [aria-pressed=true]', body)
    if (active) {
      const time = $('small', active)
      if (time) time.textContent = '约 ' + pair.leg.minutes + ' 分钟'
      active.title = active.ariaLabel = modeLabel(pair.leg, pair.leg, pair.preview)
    }
    return
  }
  const leg = $('[data-act="leg-' + (index + 1) + '"]', body)
  if (leg) leg.outerHTML = legButton(segments[index], index + 1)
  const stats = $('.day-progress', body)
  if (stats) stats.outerHTML = dayProgress(route, segments)
}
export function dayHTML(trip, route, segments, pair, network, tracing) {
  const next = route.findIndex((p) => !p.visited)
  const days = trip.days
    .map(
      (_, i) =>
        `<button data-act="day-${i}" class="${i === trip.day ? 'active' : ''}" aria-pressed="${i === trip.day}"><b><i>D</i>${String(i + 1).padStart(2, '0')}</b><small>${short(advance(trip.start, i))}</small></button>`,
    )
    .join('')
  const head = `<header class="daybar deck-head"><div class="days">${days}</div>${segments.length || tracing ? viewButton(tracing) : ''}${btn('edit', 'CalendarDays', '编辑旅行')}</header>`
  if (tracing) return head + mileage(segments)
  if (pair) return head + pairView(route, pair, network)
  const rows = route
    .map(
      (p, i) =>
        `<div class="stop${i === next ? ' current' : ''}">${legButton(segments[i - 1], i)}${stopLine(p, i, i === next)}</div>`,
    )
    .join('')
  const add = `<button data-act="find-spot" class="primary">${icon('Plus')}添加地点</button>`
  return (
    head +
    `<div class="stops">${rows}</div>` +
    (rows ? `<footer class="day-footer">${dayProgress(route, segments)}${add}</footer>` : add)
  )
}
function modeLabel(active, option, preview) {
  const { mode, label, km, minutes } = option.mode === active.mode ? active : option
  const action =
    active.mode === mode && active.road ? '恢复直连' : preview ? '预览路线' : '在日程中显示路线'
  return (label || modes[mode][1]) + ' · ' + distance(km) + ' · 约 ' + minutes + ' 分钟 · ' + action
}
function modeChoices(a, b, active, network, preview) {
  const buttons = options(a, b, network).map((option) => {
    const { mode, minutes } = option.mode === active.mode ? active : option
    const [glyph, name] = modes[mode]
    const routed = active.mode === mode && !!active.road
    const title = esc(modeLabel(active, option, preview))
    return `<button data-act="mode-${mode}" data-mode="${mode}" data-routed="${routed}" aria-pressed="${active.mode === mode}" title="${title}" aria-label="${title}">
      <span>${icon(routed ? 'Route' : glyph, 14)}${name}</span><small>约 ${minutes} 分钟</small></button>`
  })
  return `<div class="mode-choices" role="group" aria-label="出行方式">${buttons.join('')}</div>`
}
export function editStop(p, i, length, save, remove, move) {
  dialog(
    p.name,
    `<button class="checkin ${p.visited ? 'done' : ''}">${icon('Check')}<span>${p.visited ? '已打卡' : '打卡'}</span></button>
 <textarea rows="4" placeholder="写下旅行记录…" maxlength="4000">${esc(p.note)}</textarea>
 <div class="row actions">${btn('del', 'Trash2', '移除地点')}${btn('up', 'ArrowUp', '上移')}${btn('down', 'ArrowDown', '下移')}<button class="primary">保存</button></div>`,
  )
  let visited = !!p.visited
  $('.checkin', modal).onclick = (e) => {
    visited = !visited
    e.currentTarget.classList.toggle('done', visited)
    $('span', e.currentTarget).textContent = visited ? '已打卡' : '打卡'
  }
  const record = () => {
    p.note = $('textarea', modal).value.trim()
    p.visited = visited
    modal.close()
  }
  for (const [act, delta] of [
    ['up', -1],
    ['down', 1],
  ]) {
    const b = $('[data-act=' + act + ']', modal)
    b.disabled = i + delta < 0 || i + delta >= length
    b.onclick = () => {
      record()
      move(i, i + delta)
    }
  }
  $('[data-act=del]', modal).onclick = () => {
    modal.close()
    remove()
  }
  $('.primary', modal).onclick = () => {
    record()
    save()
  }
}
