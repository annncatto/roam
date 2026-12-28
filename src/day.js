import { mileage, viewButton } from './mileage'
import { btn, esc, icon, dialog, modal, $ } from './ui'
import { advance, short, options, modes } from './itinerary'
export const routeColor = '#234be0'
const distance = (km) => (km < 1 ? Math.round(km * 100) * 10 + ' m' : km.toFixed(1) + ' km')
export function dayHTML(trip, route, segments, activeLeg, network, tracing) {
  const days = trip.days
    .map(
      (_, i) =>
        `<button data-act="day-${i}" class="${i === trip.day ? 'active' : ''}" aria-pressed="${i === trip.day}"><b><i>D</i>${String(i + 1).padStart(2, '0')}</b><small>${short(advance(trip.start, i))}</small></button>`,
    )
    .join('')
  const rows = tracing
    ? ''
    : route
        .map((p, i) => {
          const leg = segments[i - 1]
          const active = activeLeg === i - 1 && !!leg
          const anchor = p.anchor === 'start' ? '出发' : p.anchor === 'end' ? '到达' : ''
          return `<div class="stop${active ? ' selected' : ''}">${leg?.minutes ? `<button class="leg" data-act="leg-${i}" aria-expanded="${active}">${icon(modes[leg.mode][0], 14)}<span>${esc(leg.label || modes[leg.mode][1])}</span>· ${distance(leg.km)} · 约 ${leg.minutes} 分钟${icon('ChevronDown', 13)}</button>` : ''}
 ${active ? modeChoices(route[i - 1], p, leg.mode, network) : ''}
 <div class="row stop-line" data-stop="${i}"><button class="seq ${active ? 'focused' : ''} ${p.visited ? 'visited' : ''}" data-act="visit-${i}" title="${p.visited ? '取消打卡' : '打卡'}" aria-label="${p.visited ? '取消打卡' : '打卡'}">${p.visited ? icon('Check', 17) : i + 1}</button>
 <button class="stop-detail" aria-label="${esc(p.name)}，旅行记录" data-act="note-${i}"><span>${esc(p.name)}</span>${p.note ? '<small>' + esc(p.note) + '</small>' : anchor && !leg?.minutes && i ? '<small>' + anchor + '</small>' : ''}${icon('NotebookPen', 15)}</button>
 ${btn('drag-' + i, 'GripVertical', '调整顺序', 'round drag')}</div></div>`
        })
        .join('')
  return `<header class="row daybar deck-head"><div class="days">${days}</div>${segments.length || tracing ? viewButton(tracing) : ''}${btn('edit', 'CalendarDays', '编辑旅行')}</header>
 ${tracing ? mileage(segments) : `<div class="stops">${rows}</div>`}
 <button data-act="find-spot" class="primary">${icon('Plus')}添加地点</button>`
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
