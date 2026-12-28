import { test } from 'node:test'
import assert from 'node:assert/strict'
import { build } from '../src/itinerary.js'
import { assignStation, calendarFile, checkReminders, watchDepartures } from '../src/departure.js'

const station = { name: '京都站', kind: 'station', id: 'kyoto', lat: 34.98, lon: 135.76 }
const draft = () => ({ start: '2028-02-29', end: '2028-03-01', hotels: [] })
const local = (value) => new Date(value).getTime()

test('Same-station tickets have independent clocks and retain them on station changes', () => {
  const d = draft()
  assignStation(d, 'arrival', station)
  assert.notEqual(d.arrival, station)
  assert.notEqual(d.arrival, d.departure)
  d.arrival.time = '12:01'
  d.arrival.remind = 5
  assert.equal(d.departure.time, undefined)
  d.departure.time = '08:10'
  assignStation(d, 'departure', { ...d.arrival, id: 'osaka', name: '大阪站' })
  assert.equal(d.departure.time, '08:10')
  assert.equal(d.departure.remind, undefined)
  assert.equal(d.arrival.remind, 5)
  assert.equal(station.time, undefined)
  assignStation(d, 'arrival', null)
  assert.equal(d.arrival, null)
  assert.equal(d.departure.name, '大阪站')
})

test('Rebuilding updates and clears times on reused anchors without losing journal entries', () => {
  const d = draft()
  d.end = d.start
  assignStation(d, 'arrival', station)
  d.arrival.time = '09:45'
  d.arrival.remind = 10
  d.departure.time = '20:00'
  const original = build({}, d)
  original.days[0][0].visited = true
  original.days[0][1].note = '北口'
  original.notified = { arrival: d.start + 'T09:45' }
  delete d.arrival.time
  delete d.arrival.remind
  d.departure.time = '20:15'
  d.departure.remind = 30
  const updated = build({}, d, original)
  const [a, b] = updated.days[0]
  assert.equal(a.visited, true)
  assert.equal(a.time, undefined)
  assert.equal(a.remind, undefined)
  assert.equal(b.note, '北口')
  assert.equal(b.time, '20:15')
  assert.equal(b.remind, 30)
  assert.deepEqual(updated.notified, original.notified)
  assert.equal(original.days[0][0].time, '09:45')
})

test('Reminders catch up across midnight once and never replay a stale train', () => {
  const trip = draft()
  trip.arrival = { ...station, time: '12:00' }
  trip.departure = { ...station, time: '00:10', remind: 30 }
  const before = checkReminders(trip, local('2028-02-29T11:59'))
  assert.deepEqual(before.messages, [])
  assert.equal(before.next, local('2028-02-29T23:40'))
  const missed = structuredClone(trip)
  const now = local('2028-03-01T00:03')
  assert.deepEqual(checkReminders(trip, now).messages, ['00:10 京都站发车'])
  const reopened = JSON.parse(JSON.stringify(trip))
  assert.deepEqual(checkReminders(reopened, now + 5000).messages, [])
  assert.deepEqual(checkReminders(missed, local('2028-03-01T00:11')).messages, [])
  reopened.departure.time = '00:30'
  assert.deepEqual(checkReminders(reopened, now).messages, ['00:30 京都站发车'])
})

test('The visible page receives due notices once, and teardown removes the timer and listeners', (t) => {
  const trip = draft()
  trip.arrival = { ...station, time: '10:00', remind: 15 }
  trip.departure = { ...station, time: '13:00', remind: 30 }
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: local('2028-02-29T09:44:50') })
  globalThis.document = new EventTarget()
  globalThis.window = new EventTarget()
  t.after(() => {
    delete globalThis.document
    delete globalThis.window
  })
  const messages = [],
    saved = []
  const stop = watchDepartures(
    trip,
    (s) => messages.push(s),
    (record) => saved.push(record),
  )
  document.hidden = true
  document.dispatchEvent(new Event('visibilitychange'))
  t.mock.timers.tick(20000)
  assert.deepEqual(messages, [])
  document.hidden = false
  document.dispatchEvent(new Event('visibilitychange'))
  window.dispatchEvent(new Event('pageshow'))
  assert.deepEqual(messages, ['10:00 抵达京都站'])
  assert.deepEqual(saved, [trip])
  stop()
  t.mock.timers.tick(local('2028-03-01T12:31') - Date.now())
  window.dispatchEvent(new Event('pageshow'))
  assert.equal(messages.length, 1)
})

test('iCalendar uses the device date offset, folds UTF-8 lines and escapes station text', () => {
  const trip = draft()
  trip.arrival = {
    ...station,
    time: '08:05',
    name: '车站,南;侧\\出口\r\nEND:VEVENT' + '京都'.repeat(30),
  }
  trip.departure = { ...station, time: '00:10', remind: 30 }
  const file = calendarFile(trip, 0)
  assert.ok(file.endsWith('END:VCALENDAR\r\n'))
  for (const line of file.split('\r\n')) assert.ok(Buffer.byteLength(line) <= 75)
  const lines = file.replace(/\r\n /g, '').split('\r\n')
  assert.equal(lines.filter((line) => line === 'BEGIN:VEVENT').length, 2)
  assert.equal(lines.filter((line) => line === 'END:VEVENT').length, 2)
  assert.equal(lines.filter((line) => line === 'BEGIN:VALARM').length, 1)
  assert.ok(lines.includes('TRIGGER:-PT30M'))
  assert.ok(lines.includes('DTSTAMP:19700101T000000Z'))
  for (const when of [new Date(2028, 1, 29, 8, 5), new Date(2028, 2, 1, 0, 10)]) {
    const stamp = when.toISOString().slice(0, 19).replace(/[-:]/g, '') + 'Z'
    assert.ok(lines.includes('DTSTART:' + stamp))
  }
  assert.ok(lines.includes('LOCATION:车站\\,南\\;侧\\\\出口\\nEND:VEVENT' + '京都'.repeat(30)))
})

test('An old trip or malformed imported clock never schedules a reminder', () => {
  for (const time of [null, 830, '9:00', '24:00', '12:60', '09:00\r\nEND:VCALENDAR']) {
    const trip = { ...draft(), departure: { ...station, time, remind: 15 } }
    assert.equal(checkReminders(trip, 0).next, Infinity)
    assert.doesNotMatch(calendarFile(trip), /BEGIN:VEVENT/)
  }
  assert.deepEqual(checkReminders(draft()).messages, [])
})
