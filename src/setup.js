import { icon, esc, btn } from './ui'
import { calendarHTML } from './calendar'
import { advance, count, short } from './itinerary'
import { leads, validTime } from './departure'
import './departure.css'
const titles = ['出行日期', '抵达与返程', '住宿']
function field(key, label, place, symbol, time = '') {
  return `<div class="field"><button data-act="find-${key}">${icon(symbol)}<span><small>${label}</small>${esc(place?.name || (symbol === 'TrainFront' ? '选择车站或机场' : '选择酒店'))}</span>${place ? '' : icon('Plus', 18)}</button>${time}${place ? btn('clear-' + key, 'X', '清除') : ''}</div>`
}
function station(key, label, day, place) {
  const time = validTime(place?.time) ? place.time : ''
  const clock = place
    ? `<input type="time" data-station-time="${key}" aria-label="${label}时间" value="${time}">`
    : ''
  const row = field(key, label + ' · ' + short(day), place, 'TrainFront', clock)
  if (!place) return row
  return (
    row +
    `<label class="station-reminder" ${time ? '' : 'hidden'}>${label}提醒
    <select data-remind="${key}" aria-label="${label}提醒">
      <option value="0">关闭</option>
      ${leads.map((lead) => `<option value="${lead}" ${place.remind === lead ? 'selected' : ''}>提前 ${lead} 分钟</option>`).join('')}
    </select></label>`
  )
}
export function setupHTML(draft, step, editing) {
  const nights = count(draft) - 1
  let content
  if (!step) content = calendarHTML(draft)
  if (step === 1) {
    const timed = [draft.arrival, draft.departure].some((p) => validTime(p?.time))
    content =
      station('arrival', '抵达', draft.start, draft.arrival) +
      station('departure', '返程', draft.end, draft.departure) +
      `<div class="station-calendar">${draft.arrival || draft.departure ? '本机时间 · 仅页面可见时提醒' : ''}
        <button type="button" data-calendar-file ${timed ? '' : 'hidden'}>${icon('CalendarDays', 15)}导出日历</button></div>`
  }
  if (step === 2) {
    content = nights
      ? field(
          'hotel0',
          short(draft.start) + ' → ' + short(draft.split ? advance(draft.start, 1) : draft.end),
          draft.hotels[0],
          'BedDouble',
        )
      : field('hotel0', '日间休息', draft.hotels[0], 'BedDouble')
    if (nights > 1)
      content +=
        (draft.split
          ? Array.from({ length: nights - 1 }, (_, i) =>
              field(
                'hotel' + (i + 1),
                short(advance(draft.start, i + 1)) + ' → ' + short(advance(draft.start, i + 2)),
                draft.hotels[i + 1],
                'BedDouble',
              ),
            ).join('')
          : '') +
        `<button class="link" data-act="split">${icon(draft.split ? 'Minus' : 'Plus', 16)}${draft.split ? '全程同住' : '分晚选酒店'}</button>`
  }
  return `<header class="deck-head">
    <div class="deck-title"><b>0${step + 1}</b><h2>${titles[step]}</h2></div>
    <div class="progress">${['CalendarDays', 'TrainFront', 'BedDouble'].map((i, n) => `<button aria-label="${titles[n]}" title="${titles[n]}" data-act="step-${n}" class="${n === step ? 'active' : n < step ? 'past' : ''}">${icon(n < step ? 'Check' : i, 17)}</button>`).join('')}</div>
  </header>
 <div class="setup-body">${content}</div>
 <div class="row actions">${step ? btn('previous', 'ChevronLeft', '上一步') : editing ? '<button class="cancel" data-act="cancel">取消</button>' : ''}<button class="primary" data-act="next">${step === 2 ? (editing ? '保存' : '开始规划') : '下一步'}${icon('ArrowRight', 20)}</button></div>`
}
