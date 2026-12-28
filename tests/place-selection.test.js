import assert from 'node:assert/strict'
import { test } from 'node:test'
import { placeSelection, insertPlaces } from '../src/place-selection.js'

const spot = (id, name, lon) => ({ id, name, lon, lat: 35, kind: 'spot', detail: '景点' })
const garden = spot('g', '公园', 135.11),
  bridge = spot('b', '桥', 135.15),
  other = spot('c', '公园', 135.25)
const localPin = spot('manual', '观景台', 135.164)

test('Prior days are distinct across providers and do not block revisiting', () => {
  const sameGarden = { ...garden, id: 'online', lon: 135.1101 }
  const trip = { day: 1, days: [[garden, sameGarden], [other], [garden]] }
  const list = placeSelection(trip)
  assert.deepEqual(list.days(sameGarden), [0, 2])
  assert.deepEqual(list.days(other), [1])
  assert.equal(list.toggle(other), false)
  assert.ok(list.toggle(sameGarden))
  assert.equal(list.indexOf(garden), 0)
  list.toggle(garden)
  assert.equal(list.items.length, 0)
  assert.deepEqual(trip.days[1], [other])
})
test('A multi-place batch follows tap order and inserts before the final anchor', () => {
  const hotel = { ...spot('h', '酒店', 135.16), anchor: 'end', kind: 'hotel' }
  const visited = { ...garden, visited: true, note: '樱花', from: 'last', mode: 'car', road: true }
  const trip = { day: 0, days: [[hotel], [visited, localPin]] }
  const list = placeSelection(trip)
  assert.deepEqual(list.withPrevious([garden], ''), [garden, localPin])
  assert.deepEqual(list.withPrevious([], '观景'), [localPin])
  for (const p of [visited, bridge, visited, other, visited]) list.toggle(p)
  assert.deepEqual(list.items, [bridge, other, visited])
  const stops = trip.days[0]
  assert.equal(insertPlaces(stops, list.items), 2)
  assert.deepEqual(stops, [bridge, other, garden, hotel])
  assert.equal(insertPlaces(stops, [garden, bridge]), -1)
  assert.equal(stops.at(-1), hotel)
  assert.equal(visited.note, '樱花')
})
