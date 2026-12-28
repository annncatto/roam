import { btn, esc, icon, dialog, modal, $ } from './ui'
import { advance, short, options, modes } from './itinerary'
export const colors = ['#2457ec', '#ed482c', '#008870', '#9a41ca', '#cc6a00']
export function dayHTML(trip, route, segments) {
  const days = trip.days
    .map(
      (_, i) =>
        `<button data-act="day-${i}" style="--tint:${colors[i % colors.length]}" class="${i === trip.day ? 'active' : ''}">D${String(i + 1).padStart(2, '0')}<small>${short(advance(trip.start, i))}</small></button>`,
    )
    .join('')
  const rows = route
    .map((p, i) => {
      const leg = segments[i - 1]
      const anchor = p.anchor === 'start' ? '出发' : p.anchor === 'end' ? '到达' : ''
      return `<div class="stop">${leg?.minutes ? `<button class="leg" data-act="leg-${i}">${icon(modes[leg.mode][0], 14)}<span>${esc(leg.label || modes[leg.mode][1])} · 约 ${leg.minutes} 分钟</span>${icon('ChevronDown', 13)}</button>` : ''}
 <div class="row stop-line"><button class="seq ${p.visited ? 'visited' : ''}" data-act="visit-${i}" title="${p.visited ? '取消打卡' : '打卡'}" aria-label="${p.visited ? '取消打卡' : '打卡'}">${p.visited ? icon('Check', 17) : i + 1}</button>
 <button class="stop-detail" data-act="note-${i}"><span>${esc(p.name)}</span>${p.note ? '<small>' + esc(p.note) + '</small>' : anchor && !leg?.minutes && i ? '<small>' + anchor + '</small>' : ''}</button>
 ${btn('note-' + i, 'NotebookPen', '记录')}${btn('drag-' + i, 'GripVertical', '调整顺序', 'round drag')}</div></div>`
    })
    .join('')
  return `<div class="row daybar"><div class="days">${days}</div>${btn('edit', 'CalendarDays', '编辑旅行')}</div>
 <div class="stops">${rows}</div>
 <button data-act="find-spot" class="primary">${icon('Plus')}添加地点</button>`
}
export function chooseMode(a, b, active, network, onPick) {
  const opts = options(a, b, network)
  dialog(
    '出行方式',
    opts
      .map(
        (o) =>
          `<button class="choice" data-mode="${o.mode}">${icon(modes[o.mode][0])}<span>${esc(o.label || modes[o.mode][1])}</span><small>约 ${o.minutes} 分钟</small>${active === o.mode ? icon('Check') : ''}</button>`,
      )
      .join(''),
  )
  for (const b of modal.querySelectorAll('[data-mode]'))
    b.onclick = () => {
      modal.close()
      onPick(b.dataset.mode)
    }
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
