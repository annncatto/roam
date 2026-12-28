import { test } from 'node:test'
import assert from 'node:assert/strict'
import { encodePath, decodePath } from '../src/leg-path.js'
import { streetEstimate } from '../src/transit.js'

const start = { lat: 36.06417012, lon: 120.30750049 }
const end = { lat: 36.06063628, lon: 120.31461197 }
const point = (p) => [p.lat, p.lon]
const path = [point(start), [36.0641997, 120.3074129], [36.062573, 120.309854], point(end)]

test('A saved street leg preserves turns to a microdegree and restores exact stop positions', () => {
  const encoded = encodePath(path)
  assert.ok(encoded.length > 0 && encoded.length < JSON.stringify(path).length / 2)
  const restored = decodePath(encoded, start, end)
  assert.deepEqual(restored, [point(start), [36.0642, 120.307413], path[2], point(end)])
  assert.equal(encodePath(restored), encoded)
  assert.deepEqual(path[1], [36.0641997, 120.3074129])
  const a = { lat: -90, lon: 180 }
  const b = { lat: 90, lon: -180 }
  const extreme = [point(a), point(b)]
  assert.deepEqual(decodePath(encodePath(extreme), a, b), extreme)
})

test('Geometry is bound to both stops in order with a two-metre tolerance', () => {
  const code = encodePath(path)
  const adjusted = { ...start, lat: start.lat + 0.000015 }
  assert.deepEqual(decodePath(code, adjusted, end)[0], point(adjusted))
  assert.equal(decodePath(code, end, start), null)
  assert.equal(decodePath(code, { ...start, lat: start.lat + 0.00002 }, end), null)
  assert.equal(decodePath(code, start, { ...end, lon: end.lon - 0.00003 }), null)
  assert.equal(decodePath(code, start, { lat: NaN, lon: end.lon }), null)
  assert.equal(decodePath(code, undefined, end), null)
})

test('Malformed, overflowing and out-of-range coordinates cannot be restored', () => {
  const zero = { lat: 0, lon: 0 }
  for (const code of [
    null,
    1234,
    {},
    [],
    '',
    '??',
    '???',
    '????_',
    '????@',
    '????\n?',
    '????界?',
    '_????',
    '______????',
    '~~~~~~????',
  ])
    assert.equal(decodePath(code, zero, zero), null)
  const edge = { lat: 90, lon: 180 }
  const code = encodePath([point(edge), point(edge)])
  // A one-unit excursion beyond either limit is invalid even when it returns.
  assert.equal(decodePath(code + 'A?@?', edge, edge), null)
  assert.equal(decodePath(code + '?A?@', edge, edge), null)
  for (const bad of [[91, 0], [0, -181], [Infinity, 0], ['0', 1], [0], null]) {
    assert.equal(encodePath([point(start), bad, point(end)]), '')
  }
})

test('Point and string limits apply independently, without partial results', () => {
  const zero = { lat: 0, lon: 0 }
  const short = Array(3000).fill([0, 0])
  assert.equal(decodePath(encodePath(short), zero, zero).length, 3000)
  assert.equal(encodePath([...short, [0, 0]]), '')
  assert.equal(decodePath('??'.repeat(3001), zero, zero), null)
  const pair = [
    [80, 120],
    [0, 0],
  ]
  const long = Array(501).fill(pair).flat()
  assert.equal(encodePath(long), '')
  assert.equal(decodePath(encodePath(pair).repeat(501), { lat: 80, lon: 120 }, zero), null)
})

test('Street times use the actual bends and the existing walk and drive speeds', () => {
  const bend = [
    [0, 0],
    [0, 0.01],
    [0.01, 0.01],
  ]
  const walk = streetEstimate(bend, 'walk')
  assert.equal(walk.path, bend)
  assert.ok(Math.abs(walk.km - (6371.0088 * Math.PI) / 9000) < 1e-8)
  assert.equal(walk.minutes, 30)
  const drive = streetEstimate(bend, 'car')
  assert.equal(drive.km, walk.km)
  assert.equal(drive.minutes, 10)
  const long = [
    [0, 0],
    [0, (26 * 180) / (Math.PI * 6371.0088)],
  ]
  assert.equal(streetEstimate(long, 'car').minutes, 50)
  assert.equal(
    streetEstimate(
      [
        [0, 0],
        [0, 0],
      ],
      'walk',
    ).minutes,
    0,
  )
  assert.equal(streetEstimate([], 'walk'), null)
  assert.equal(streetEstimate(bend, 'metro'), null)
})
