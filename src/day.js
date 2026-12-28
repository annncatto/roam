import { mileage, viewButton } from './mileage'
import { btn, esc, icon, dialog, modal, $ } from './ui'
import { advance, short, options, modes, totals } from './itinerary'
export const routeColor = '#234be0'
const distance = (km) => (km < 1 ? Math.round(km * 100) * 10 + ' m' : km.toFixed(1) + ' km')
function dayProgress(route, segments) {
  const { km, minutes } = totals(segments)
  const count = route.filter((p) => p.visited).length
  const length = route.length
  const meter =
    length <= 18
      ? route.map((p, i) => `<i data-meter="${i}" class="${p.visited ? 'filled' : ''}"></i>`).join('')
      : `<i class="filled" style="width:${(count / length) * 100}%"></i>`
  return `<div class="day-progress">
    <div class="day-count"><span>${count === length ? icon('Check', 16) : '打卡'}</span><b>${count}</b><small>/ ${length}</small>
      <div class="day-meter" role="progressbar" aria-label="当天已打卡" aria-valuemin="0" aria-valuenow="${count}" aria-valuemax="${length}">${meter}</div>
    </div>
    ${minutes ? `<div class="day-estimate">${distance(km)} · 约 ${minutes} 分钟</div>` : ''}
  </div>`
}
function stopSymbol(p) {
  if (p.kind === 'hotel' || p.anchor === 'hotel') return 'BedDouble'
  if (p.kind === 'station') return /机场|空港|airport/i.test(p.name) ? 'Luggage' : 'TrainFront'
  return ''
}

// Only the focused row carries an illustration. Match it to the type of stop.
const scenes = {
  TrainFront:
    'M0 47C4 42 14 41 28 32L47 19Q54 14 71 14H112V48H0ZM39 31L50 22Q57 18 67 18L60 27ZM70 21H82V27H68ZM87 21H99V27H87ZM104 21H112V27H104Z',
  Luggage:
    'M5 43L15 38L20 23L25 21L26 34L47 26L42 6L49 3L64 20L91 10Q108 7 103 14L71 30L64 48H56L57 35L27 43L16 42Z',
  BedDouble:
    'M8 48V40H20V27H30V35H43V14H49V9H65V14H71V31H81V21H93V35H112V48ZM49 20H53V24H49ZM60 20H64V24H60ZM49 28H53V32H49ZM60 28H64V32H60ZM53 39H61V48H53Z',
  city: 'M0 48L8 43H15V35H20V31H28V39H35V23H42V15H47V11H49V5H50V11H52V15H57V37H61V32H69V23L76 20V15L78 14V19L85 16V33H90V28H100V36H112V48Z',
}
function stopScene(symbol) {
  return `<svg class="stop-scene" viewBox="0 0 112 48" aria-hidden="true"><path fill="currentColor" fill-rule="evenodd" d="${scenes[symbol] || scenes.city}"/></svg>`
}
export function dayHTML(trip, route, segments, activeLeg, network, tracing) {
  const next = activeLeg < 0 ? route.findIndex((p) => !p.visited) : -1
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
          const symbol = stopSymbol(p)
          const target = active || i === next
          const time = /^([01]\d|2[0-3]):[0-5]\d$/.test(p.time) ? p.time : ''
          const note = p.note || (anchor && !leg?.minutes && i ? anchor : '')
          const check = p.visited ? '取消打卡' : '打卡'
          return `<div class="stop${active ? ' selected' : ''}">${leg?.minutes ? `<button class="leg" data-act="leg-${i}" aria-expanded="${active}">${icon(modes[leg.mode][0], 14)}<span>${esc(leg.label || modes[leg.mode][1])}</span>· ${distance(leg.km)} · 约 ${leg.minutes} 分钟${icon('ChevronDown', 13)}</button>` : ''}
 ${active ? modeChoices(route[i - 1], p, leg.mode, network) : ''}
 <div class="row stop-line${target ? ' target' : ''}" data-stop="${i}" ${i === next ? 'aria-current="step"' : ''}>
 ${target ? stopScene(symbol) : ''}
 <button class="seq ${active ? 'focused' : ''} ${p.visited ? 'visited' : ''}" data-act="visit-${i}" title="${check}" aria-label="${check}，${esc(p.name)}" aria-pressed="${!!p.visited}">${p.visited ? icon('Check', 18) : i + 1}</button>
 <button class="stop-detail" aria-label="${i === next ? '下一站，' : ''}${esc(p.name)}${time ? '，' + time : ''}，旅行记录" data-act="note-${i}">
   <strong><span>${esc(p.name)}</span>${time ? '<time>' + time + '</time>' : ''}</strong>${note ? '<small>' + esc(note) + '</small>' : ''}
   ${symbol && !target ? '<i class="stop-symbol">' + icon(symbol, 17) + '</i>' : ''}${icon('NotebookPen', 15)}
 </button>
 ${btn('drag-' + i, 'GripVertical', '调整顺序', 'round drag')}</div></div>`
        })
        .join('')
  const add = `<button data-act="find-spot" class="primary">${icon('Plus')}添加地点</button>`
  return `<header class="row daybar deck-head"><div class="days">${days}</div>${segments.length || tracing ? viewButton(tracing) : ''}${btn('edit', 'CalendarDays', '编辑旅行')}</header>
 ${tracing ? mileage(segments) : `<div class="stops">${rows}</div>`}
 ${rows ? `<footer class="day-footer">${dayProgress(route, segments)}${add}</footer>` : add}`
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
