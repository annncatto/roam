import { scene } from './scene'
import { icon } from './ui'
import './calendar.css'

const DAY = 86400000
const MAX_DAYS = 90
const week = [...'一二三四五六日']
const pad = (n) => String(n).padStart(2, '0')
// Treat civil dates as UTC midnights so a daylight-saving boundary never adds a day.
const stamp = (iso) => Date.parse(iso + 'T00:00:00Z')
const isoDate = (ms) => new Date(ms).toISOString().slice(0, 10)
const label = (iso) => iso.replace(/^(\d+)-0?(\d+)-0?(\d+)$/, '$1年$2月$3日')
const field = (draft) => (draft.calField === 'end' ? 'end' : 'start')
const month = (draft) => draft.calMonth || draft[field(draft)].slice(0, 7)
const lastEnd = (draft) => isoDate(stamp(draft.start) + (MAX_DAYS - 1) * DAY)
const shiftMonth = (ym, step) => {
  const date = new Date(ym + '-01T00:00:00Z')
  date.setUTCMonth(date.getUTCMonth() + step)
  return isoDate(date).slice(0, 7)
}

function dateField(draft, key) {
  const title = key === 'start' ? '出发' : '返程'
  const date = draft[key]
  return `<button type="button" class="cal-field" data-cal-field="${key}"
    aria-pressed="${key === field(draft)}" aria-label="${title}，${label(date)}" title="${label(date)}">
    <span>${title}</span><strong>${date.slice(5).replace('-', '/')}</strong></button>`
}

function picker(unit, value, first, last) {
  const isYear = unit === 'year'
  const suffix = isYear ? '年' : '月'
  const options = []
  for (let i = first; i <= last; i++) {
    options.push(`<option value="${i}"${i === value ? ' selected' : ''}>${i}${suffix}</option>`)
  }
  return `<label class="cal-picker">${value}${suffix}
    <select aria-label="选择${suffix}份" data-cal-picker="${unit}">${options.join('')}</select></label>`
}

export function calendarHTML(draft) {
  const active = field(draft)
  const current = month(draft)
  const [year, number] = current.split('-').map(Number)
  const limit = active === 'end' ? lastEnd(draft) : '9999-12-31'
  const maxMonth = limit.slice(0, 7)
  const now = new Date()
  const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
  const first = stamp(current + '-01')
  const monday = first - ((new Date(first).getUTCDay() + 6) % 7) * DAY
  const focus = [draft[active], today, current + '-01'].find((d) => d.startsWith(current) && d <= limit)
  const days = []
  for (let i = 0; i < 42; i++) {
    const date = isoDate(monday + i * DAY)
    const inRange = date >= draft.start && date <= draft.end
    const classes = ['cal-day']
    if (date === draft.start) classes.push('cal-start')
    if (date === draft.end) classes.push('cal-end')
    if (!date.startsWith(current)) classes.push('cal-other')
    days.push(`<button type="button" class="${classes.join(' ')}" data-cal-day="${date}"
      aria-label="${label(date)} 星期${week[i % 7]}" aria-pressed="${inRange}"
      ${date === today ? 'aria-current="date"' : ''} ${date === focus ? '' : 'tabindex="-1"'}
      ${date > limit ? 'disabled title="行程最长 90 天"' : ''}><span>${+date.slice(-2)}</span></button>`)
  }
  return `<div class="cal-root">
    <div class="cal-fields">${scene()}${dateField(draft, 'start')}
      <span class="cal-span">${(stamp(draft.end) - stamp(draft.start)) / DAY + 1} 天</span>${dateField(draft, 'end')}
    </div>
    <div class="cal-nav">
      <button type="button" data-cal-step="-1" aria-label="上个月"${current === '1000-01' ? ' disabled' : ''}>${icon('ChevronLeft', 18)}</button>
      <div class="cal-month">
        ${picker('year', year, Math.max(1000, year - 15), Math.min(year + 15, +maxMonth.slice(0, 4)))}
        ${picker('month', number, 1, current.slice(0, 4) === maxMonth.slice(0, 4) ? +maxMonth.slice(-2) : 12)}
      </div>
      <button type="button" data-cal-step="1" aria-label="下个月"${current >= maxMonth ? ' disabled title="行程最长 90 天"' : ''}>${icon('ChevronRight', 18)}</button>
    </div>
    <div class="cal-grid" role="group" aria-label="选择${active === 'start' ? '出发' : '返程'}日期">
      ${week.map((d) => `<span class="cal-week" aria-hidden="true">${d}</span>`).join('')}
      ${days.join('')}
    </div>
  </div>`
}

export function bindCalendar(root, draft, update) {
  const calendar = root.querySelector('.cal-root')
  if (!calendar) return
  const redraw = (selector) => {
    update()
    if (selector) root.querySelector(selector)?.focus({ preventScroll: true })
  }
  const flip = (ym, focus) => {
    const max = field(draft) === 'end' ? lastEnd(draft).slice(0, 7) : '9999-12'
    draft.calMonth = ym > max ? max : ym
    redraw(focus)
  }
  calendar.onchange = (event) => {
    const el = event.target
    const [year, number] = month(draft).split('-')
    const unit = el.dataset.calPicker
    flip(
      unit === 'year' ? el.value + '-' + number : year + '-' + pad(el.value),
      `[data-cal-picker="${unit}"]`,
    )
  }
  calendar.onclick = (event) => {
    const button = event.target.closest('button')
    if (!button || button.disabled) return
    const { calStep, calField, calDay } = button.dataset
    const keyboard = event.detail === 0
    if (calStep) {
      flip(shiftMonth(month(draft), Number(calStep)), keyboard && `[data-cal-step="${calStep}"]`)
      return
    }
    if (calField) {
      draft.calField = calField
      draft.calMonth = draft[calField].slice(0, 7)
    } else if (calDay) {
      if (field(draft) === 'start' || calDay < draft.start) {
        draft.start = draft.end = calDay
        draft.calField = 'end'
      } else {
        draft.end = calDay
        draft.calField = 'start'
      }
      draft.calMonth = calDay.slice(0, 7)
    }
    redraw(keyboard && `[data-cal-day="${calDay || draft[calField]}"]`)
  }
  calendar.onkeydown = (event) => {
    const date = event.target.dataset.calDay
    const delta = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[event.key]
    if (!date || !delta) return
    event.preventDefault()
    const target = isoDate(stamp(date) + delta * DAY)
    if (field(draft) === 'end' && target > lastEnd(draft)) return
    const selector = `[data-cal-day="${target}"]`
    if (!target.startsWith(month(draft))) flip(target.slice(0, 7), selector)
    else calendar.querySelector(selector)?.focus({ preventScroll: true })
  }
}
