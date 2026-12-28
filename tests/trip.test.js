import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { geoLength } from 'd3-geo'
import { build, legs, count, advance, totals } from '../src/itinerary.js'
import { getMetro, estimate } from '../src/transit.js'
import { getPlaces } from '../src/places.js'
import { loadCities, searchCities } from '../src/cities.js'

globalThis.fetch = async (url) => {
  assert.ok(url.startsWith('./'), 'expected local data')
  return new Response(await readFile('./public/' + url))
}
const cities = await loadCities()
const city = cities.find((c) => c.name === '青岛')
const points = await getPlaces(city)
const byId = (id) => points.find((p) => p.id === id)
const station = byId('station'),
  hotel = byId('manxin')
const basic = {
  arrival: station,
  departure: station,
  start: '2028-02-28',
  end: '2028-03-01',
  hotels: [hotel, hotel],
}
test('Matching by Chinese name, pinyin and English', async () => {
  for (const name of ['青岛', 'qingdao', '青岛市', 'Tsingtao', 'qd'])
    assert.equal((await searchCities(name))[0], city)
  assert.ok(cities.length > 4000)
})
test('Local dates, station endpoints and overnight stays', () => {
  assert.equal(advance(basic.start, 1), '2028-02-29')
  assert.equal(count(basic), 3)
  const trip = build(city, basic)
  assert.deepEqual(
    trip.days.map((day) => day.map((p) => p.id)),
    [
      ['station', 'manxin'],
      ['manxin', 'manxin'],
      ['manxin', 'station'],
    ],
  )
  assert.notEqual(trip.days[1][0], trip.days[1][1])
})
test('Shortening and extending trips preserves journal entries', () => {
  const trip = build(city, basic)
  trip.days[2][1].note = 'Return'
  trip.days[1][0].visited = true
  trip.days[1].push(byId('pier'))
  const one = build(city, { ...basic, end: basic.start, departure: null }, trip)
  assert.equal(one.days.length, 1)
  assert.ok(one.days[0].some((p) => p.note === 'Return'))
  assert.ok(one.days[0].some((p) => p.visited))
  assert.ok(one.days[0].some((p) => p.id === 'pier'))
  const extended = build(city, { ...basic, end: '2028-03-02' }, trip)
  assert.ok(extended.days[2].some((p) => p.note === 'Return'))
  const newHotel = build(city, { ...basic, end: basic.start, hotels: [byId('crowne')] }, one)
  assert.ok(newHotel.days[0].some((p) => p.id === 'crowne'))
})
test('Qingdao transit and per-leg mode overrides', async () => {
  const network = await getMetro(city)
  assert.equal(network.lines.length, 8)
  assert.ok(network.stations.length >= 160)
  const square = byId('wusi')
  const estimated = estimate(station, square, 'metro', network)
  assert.ok(estimated.minutes > 0 && estimated.path.length > 3)
  assert.match(estimated.label, /3/)
  const override = { ...square, mode: 'walk', from: station.id }
  assert.equal(legs([station, override], network)[0].mode, 'walk')
  assert.equal(estimate(station, square, 'metro').minutes, 0)
})

test('Leg distances follow the plotted path, including walking access and reversed routes', async () => {
  const network = await getMetro(city)
  const from = byId('aquarium_bio')
  const to = byId('beach_one')
  const walk = estimate(from, to, 'walk', network)
  const reverse = estimate(to, from, 'walk', network)
  const metro = estimate(station, byId('wusi'), 'metro', network)
  const car = estimate(byId('beer_street'), byId('bridge'), 'car', network)
  for (const { path, km } of [walk, reverse, metro, car]) {
    const coordinates = path.map(([lat, lon]) => [lon, lat])
    const expected = geoLength({ type: 'LineString', coordinates }) * 6371.0088
    assert.ok(Math.abs(km - expected) < 1e-8)
  }
  assert.ok(Math.abs(walk.km - reverse.km) < 1e-8)
})

test('Estimates without geometry use mode-specific detours and sum before rounding', () => {
  const a = { id: 'a', lat: 0, lon: 179.995 }
  const b = { id: 'b', lat: 0, lon: -179.995 }
  const direct = (6371.0088 * Math.PI) / 18000
  const route = [a, { ...b, from: a.id, mode: 'walk' }, { ...a, from: b.id, mode: 'car' }, a]
  const segments = legs(route)
  assert.ok(Math.abs(segments[0].km - 1.24 * direct) < 1e-8)
  assert.ok(Math.abs(segments[1].km - 1.35 * direct) < 1e-8)
  assert.equal(segments[2].km, 0)
  assert.equal(estimate(a, b, 'metro').km, 0)
  assert.deepEqual(totals(segments), {
    km: segments[0].km + segments[1].km,
    minutes: segments[0].minutes + segments[1].minutes,
  })
  assert.deepEqual(totals([]), { km: 0, minutes: 0 })
})
