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

test('Chosen roads survive backup and public sharing for their original directed pair only', async () => {
  const { legBetween, setLeg } = await import('../src/itinerary.js')
  const { encodePath } = await import('../src/leg-path.js')
  const { publication, decode } = await import('../src/public-routes.js')
  const to = { id: 'park', name: '公园', lat: 34.99, lon: 135.77 }
  const other = { id: 'hill', name: '山', lat: 35.01, lon: 135.79 }
  setLeg(arrival, to, 'car', true)
  to.roadPath = encodePath([
    [34.98, 135.76],
    [34.98, 135.77],
    [34.99, 135.77],
  ])
  const trip = { ...base, days: [[arrival, to], []] }
  const publish = async (t) => (await decode({ ...(await publication(t)), number: 1 })).trip
  for (const source of [trip, await publish(trip)]) {
    const [a, b] = importTrip(source, true).days[0]
    const leg = legBetween(a, b)
    assert.equal(leg.road, true)
    assert.deepEqual(leg.path[1], [34.98, 135.77])
    assert.equal(legBetween(other, b).road, undefined)
    setLeg(a, b, 'walk', true)
    assert.equal(b.roadPath, undefined)
    assert.equal(legBetween(a, b).mode, 'walk')
    setLeg(a, b, 'walk', false)
    assert.equal(legBetween(a, b).road, false)
  }
  const rearranged = await publish({ ...trip, days: [[other, to], []] })
  assert.equal(rearranged.days[0][1].roadPath, undefined)
  const invalid = importTrip(
    { ...trip, days: [[arrival, { ...to, roadPath: 'not a route' }], []] },
    true,
  )
  assert.equal(invalid.days[0][1].roadPath, undefined)
})
