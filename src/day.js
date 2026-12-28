import { scene } from './scene'
import { mileage, viewButton } from './mileage'
import { btn, esc, icon, dialog, modal, $ } from './ui'
import { advance, short, options, modes, totals } from './itinerary'
export const routeColor = '#234be0'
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
 <button class="stop-detail" aria-label="${target && !pair ? '下一站，' : ''}${esc(p.name)}${time ? '，' + time : ''}，旅行记录" data-act="note-${i}">
   <strong><span>${esc(p.name)}</span>${time ? '<time>' + time + '</time>' : ''}</strong>${p.note ? '<small>' + esc(p.note) + '</small>' : ''}
 </button>
 ${pair ? '' : btn('drag-' + i, 'GripVertical', '调整顺序', 'round drag')}</div>`
}
function legButton(leg, i) {
  if (!leg?.minutes) return ''
  const label = leg.label || modes[leg.mode][1]
  return `<button class="leg" data-act="leg-${i}" aria-label="${esc(label)}，${distance(leg.km)}，约 ${leg.minutes} 分钟，选择交通方式" title="${esc(label)}" aria-expanded="false">${icon(modes[leg.mode][0], 15)}<span>${distance(leg.km)}</span><small>约 ${leg.minutes} 分</small></button>`
}
function pairView(route, segments, i, network) {
  const leg = segments[i]
  const previous = i ? btn('leg-' + i, 'ArrowLeft', '上一段') : '<span></span>'
  const next = i + 1 < segments.length ? btn('leg-' + (i + 2), 'ArrowRight', '下一段') : '<span></span>'
  return `<section class="pair-card">
   ${stopLine(route[i], i, false, false, true)}
   <div class="pair-meta">${icon(modes[leg.mode][0], 16)}<span>${esc(leg.label || modes[leg.mode][1])}</span>${distance(leg.km)}</div>
   ${stopLine(route[i + 1], i + 1, true, true, true)}
   ${modeChoices(route[i], route[i + 1], leg.mode, network)}
  </section>
  <nav class="pair-nav">${previous}<button data-act="leg-${i + 1}" aria-expanded="true">${icon('Route', 16)}全部地点</button>${next}</nav>`
}
export function dayHTML(trip, route, segments, activeLeg, network, tracing) {
  const next = route.findIndex((p) => !p.visited)
  const days = trip.days
    .map(
      (_, i) =>
        `<button data-act="day-${i}" class="${i === trip.day ? 'active' : ''}" aria-pressed="${i === trip.day}"><b><i>D</i>${String(i + 1).padStart(2, '0')}</b><small>${short(advance(trip.start, i))}</small></button>`,
    )
    .join('')
  const head = `<header class="daybar deck-head"><div class="days">${days}</div>${segments.length || tracing ? viewButton(tracing) : ''}${btn('edit', 'CalendarDays', '编辑旅行')}</header>`
  if (tracing) return head + mileage(segments)
  if (activeLeg >= 0) return head + pairView(route, segments, activeLeg, network)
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
function modeChoices(a, b, active, network) {
  const buttons = options(a, b, network).map(({ mode, label, km, minutes }) => {
    const [glyph, name] = modes[mode]
    const title = esc(label || name) + ' · ' + distance(km) + ' · 约 ' + minutes + ' 分钟'
    return `<button data-act="mode-${mode}" data-mode="${mode}" aria-pressed="${active === mode}" title="${title}" aria-label="${title}">
      <span>${icon(glyph, 14)}${name}</span><small>约 ${minutes} 分钟</small></button>`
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
