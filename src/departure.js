export const leads = [5, 10, 15, 30, 60, 90, 120]
export const validTime = (value) => typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value)
const keys = ['arrival', 'departure']

export function assignStation(draft, key, place) {
  const previous = draft[key]
  if (!place) {
    draft[key] = null
    return
  }
  // A place can come from the other end of the route or the pooled search results.
  const clean = { ...place }
  delete clean.time
  delete clean.remind
  draft[key] = { ...clean }
  if (validTime(previous?.time)) {
    draft[key].time = previous.time
    if (leads.includes(previous.remind)) draft[key].remind = previous.remind
  }
  if (key === 'arrival' && !draft.departure) draft.departure = clean
}

function events(trip) {
  const list = []
  for (const key of keys) {
    const stop = trip[key]
    const date = key === 'arrival' ? trip.start : trip.end
    if (!validTime(stop?.time) || !/^\d{4}-\d\d-\d\d$/.test(date)) continue
    const local = date + 'T' + stop.time
    // The form uses the device's wall clock, including the offset on the travel date.
    const when = new Date(local)
    const at = when.getTime()
    if (!Number.isFinite(at)) continue
    const lead = leads.includes(stop.remind) ? stop.remind : 0
    const action = key === 'arrival' ? '抵达' : /机场|空港|airport/i.test(stop.name) ? '起飞' : '发车'
    list.push({ key, stop, local, at, lead, action })
  }
  return list
}

// Catch up on reopening, even when the reminder falls on the previous day.
// Do not replay notices once the scheduled minute has passed.
export function checkReminders(trip, now = Date.now()) {
  const messages = []
  let next = Infinity
  for (const { key, stop, local, at, lead, action } of events(trip)) {
    if (!lead || trip.notified?.[key] === local || now >= at + 60000) continue
    const due = at - lead * 60000
    if (now < due) {
      next = Math.min(next, due)
      continue
    }
    trip.notified = { ...trip.notified, [key]: local }
    messages.push(stop.time + ' ' + (key === 'arrival' ? action + stop.name : stop.name + action))
  }
  return { messages, next }
}

export function watchDepartures(trip, notify, persist) {
  if (!trip || !events(trip).some((event) => event.lead)) return () => {}
  let timer
  function tick() {
    clearTimeout(timer)
    if (document.hidden) return
    const { messages, next } = checkReminders(trip)
    if (messages.length) {
      persist(trip)
      notify(messages.join(' · '))
    }
    // Re-evaluate after a clock or time-zone change, without polling every second.
    if (Number.isFinite(next)) timer = setTimeout(tick, Math.min(60000, next - Date.now()))
  }
  document.addEventListener('visibilitychange', tick)
  window.addEventListener('pageshow', tick)
  tick()
  return () => {
    clearTimeout(timer)
    document.removeEventListener('visibilitychange', tick)
    window.removeEventListener('pageshow', tick)
  }
}

function text(value) {
  return String(value)
    .replace(/[\\;,]/g, '\\$&')
    .replace(/\r\n?|\n/g, '\\n')
}
const utc = (ms) =>
  new Date(ms)
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}Z$/, 'Z')

// RFC 5545 folds at 75 octets, counting the continuation space. Never split a UTF-8 character.
function fold(line) {
  const encoder = new TextEncoder()
  let out = '',
    used = 0
  for (const ch of line) {
    const width = encoder.encode(ch).length
    if (used + width > 75) {
      out += '\r\n '
      used = 1
    }
    out += ch
    used += width
  }
  return out
}

export function calendarFile(trip, now = Date.now()) {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Yaoye//Travel//ZH']
  for (const { key, stop, local, at, lead, action } of events(trip)) {
    const summary = action + ' · ' + text(stop.name)
    const id = trip.id || local + '-' + (stop.id || stop.name)
    lines.push(
      'BEGIN:VEVENT',
      'UID:' + key + '-' + text(id) + '@yaoye',
      'DTSTAMP:' + utc(now),
      'DTSTART:' + utc(at),
      'SUMMARY:' + summary,
      'LOCATION:' + text(stop.name),
    )
    if (lead)
      lines.push(
        'BEGIN:VALARM',
        'ACTION:DISPLAY',
        'TRIGGER:-PT' + lead + 'M',
        'DESCRIPTION:' + summary,
        'END:VALARM',
      )
    lines.push('END:VEVENT')
  }
  return [...lines, 'END:VCALENDAR', ''].map(fold).join('\r\n')
}

function download(draft) {
  const file = new Blob([calendarFile(draft)], { type: 'text/calendar;charset=utf-8' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(file)
  a.download = 'Yaoye-' + draft.start + '.ics'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

export function bindDepartures(root, draft) {
  const button = root.querySelector('[data-calendar-file]')
  button.onclick = () => download(draft)
  for (const input of root.querySelectorAll('[data-station-time]')) {
    const key = input.dataset.stationTime
    const select = root.querySelector('[data-remind="' + key + '"]')
    const update = () => {
      const stop = { ...draft[key] }
      if (validTime(input.value)) stop.time = input.value
      else delete stop.time
      if (stop.time && leads.includes(+select.value)) stop.remind = +select.value
      else delete stop.remind
      draft[key] = stop
      select.parentElement.hidden = !stop.time
      button.hidden = !keys.some((k) => validTime(draft[k]?.time))
    }
    input.oninput = input.onchange = select.onchange = update
  }
}
