import { icon, esc, btn } from './ui'
import { calendarHTML } from './calendar'
import { advance, count, short } from './itinerary'
const titles = ['出行日期', '抵达与返程', '住宿']
function field(key, label, place, symbol) {
  return `<div class="field"><button data-act="find-${key}">${icon(symbol)}<span><small>${label}</small>${esc(place?.name || (symbol === 'TrainFront' ? '选择车站或机场' : '选择酒店'))}</span>${place ? '' : icon('Plus', 18)}</button>${place ? btn('clear-' + key, 'X', '清除') : ''}</div>`
}
export function setupHTML(draft, step, editing) {
  const nights = count(draft) - 1
  let content
  if (!step) content = calendarHTML(draft)
  if (step === 1)
    content =
      field('arrival', '抵达', draft.arrival, 'TrainFront') +
      field('departure', '返程', draft.departure, 'TrainFront')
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
