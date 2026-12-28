import { test } from 'node:test'
import assert from 'node:assert/strict'
import { importTrip } from '../src/trip-import.js'
import { build } from '../src/itinerary.js'

const city = { name: '京都', code: 'JP', lat: 35, lon: 135.75, zoom: 13 }
const arrival = {
  id: 'station',
  name: '京都站',
  lat: 34.98,
  lon: 135.76,
  kind: 'station',
  time: '07:10',
  remind: 10,
}
const base = build(city, { start: '2027-01-30', end: '2027-01-31', arrival, hotels: [] })
test('Sources follow locally edited dates but only the Issue can supply a public author', () => {
  const source = { number: 25, author: 'traveler' }
  const trip = { ...base, source, notified: { arrival: '2027-01-30T07:10' } }
  const local = importTrip(trip)
  assert.deepEqual(build(city, { ...local, end: '2027-02-01' }, local).source, source)
  const remote = importTrip(trip, true)
  assert.equal(remote.source, undefined)
  assert.equal(remote.notified, undefined)
  assert.deepEqual(remote.arrival, arrival)
  assert.deepEqual(remote.days[0][0], base.days[0][0])
})
test('Reject inconsistent days and coordinates and discard unknown stop data', () => {
  for (const bad of [
    { day: -1 },
    { end: '2027-02-30' },
    { city: { ...city, zoom: 20 } },
    { days: [[]] },
    { days: [[{ ...arrival, lon: 200 }], []] },
  ])
    assert.equal(importTrip({ ...base, ...bad }, true), null)
  const malformed = {
    ...arrival,
    anchor: 'constructor',
    mode: 'invalid',
    note: {},
    time: '25:00',
    extra: 'unknown',
  }
  const [stop] = importTrip({ ...base, days: [[malformed], []] }, true).days[0]
  for (const k of ['mode', 'anchor', 'note', 'time', 'remind', 'extra']) assert.equal(stop[k], undefined)
})
