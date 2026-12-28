import { test } from 'node:test'
import assert from 'node:assert/strict'
import { streetPath } from '../src/roads.js'

// A zoom-14 tile just southeast of (0°, 0°), with ~0.60 m per geometry unit.
const z = 14
const origin = 2 ** (z - 1)
const extent = 4096
function place(x, y) {
  const unit = (2 * Math.PI) / (extent * 2 ** z)
  return {
    lat: (Math.atan(Math.sinh(-y * unit)) * 180) / Math.PI,
    lon: (x * unit * 180) / Math.PI,
  }
}

function line(points, properties = {}) {
  return {
    type: 2,
    extent,
    properties: { class: 'minor', ...properties },
    loadGeometry: () => [points.map(([x, y]) => ({ x, y }))],
  }
}

function tile(features, dx = 0, dy = 0) {
  const transportation = { length: features.length, feature: (i) => features[i] }
  return { x: origin + dx, y: origin + dy, z, tile: { layers: { transportation } } }
}

const a = place(300, 1000)
const b = place(3700, 1000)
const straight = (props) =>
  line(
    [
      [100, 1000],
      [3900, 1000],
    ],
    props,
  )

test('Buffered geometry connects across adjacent tiles and preserves exact trip endpoints', () => {
  const west = tile([
    line([
      [100, 1000],
      [4160, 1000],
    ]),
  ])
  const east = tile(
    [
      line([
        [-64, 1000],
        [1200, 1000],
        [1200, 4160],
      ]),
    ],
    1,
  )
  const south = tile(
    [
      line([
        [1200, -64],
        [1200, 3000],
      ]),
    ],
    1,
    1,
  )
  const end = place(5296, 6600)
  assert.equal(streetPath([west, south], a, end, 'walk'), null)
  const path = streetPath([west, east, south], a, end, 'walk')
  assert.deepEqual(path[0], [a.lat, a.lon])
  assert.deepEqual(path.at(-1), [end.lat, end.lon])
  assert.ok(path.some(([lat, lon]) => Math.abs(lon - end.lon) < 1e-8 && Math.abs(lat - a.lat) < 1e-8))
  assert.equal(streetPath([west, south], a, end, 'walk'), null)
})

test('Vehicle direction applies to mid-block endpoints but does not restrict walkers', () => {
  for (const oneway of [1, -1]) {
    const data = [tile([straight({ oneway })])]
    const [from, to] = oneway === 1 ? [a, b] : [b, a]
    assert.ok(streetPath(data, from, to, 'car'))
    assert.equal(streetPath(data, to, from, 'car'), null)
    assert.ok(streetPath(data, to, from, 'walk'))
  }
})

test('Only open streets permitted for the requested mode are used', () => {
  const available = (properties, mode) => !!streetPath([tile([straight(properties)])], a, b, mode)
  for (const forbidden of [
    { class: 'rail' },
    { class: 'transit', subclass: 'subway' },
    { access: 'private' },
    { access: 'no' },
    { construction: 'yes' },
  ]) {
    assert.equal(available(forbidden, 'walk'), false)
    assert.equal(available(forbidden, 'car'), false)
  }
  for (const exclusive of [
    { class: 'path', subclass: 'steps' },
    { class: 'pedestrian' },
    { motor_vehicle: 'no' },
  ]) {
    assert.equal(available(exclusive, 'walk'), true)
    assert.equal(available(exclusive, 'car'), false)
  }
  for (const exclusive of [{ class: 'motorway' }, { class: 'trunk' }, { foot: 'no' }]) {
    assert.equal(available(exclusive, 'walk'), false)
    assert.equal(available(exclusive, 'car'), true)
  }
})

test('The shortest permitted route is recomputed for a change of mode', () => {
  const detour = line([
    [100, 1000],
    [100, 2600],
    [3900, 2600],
    [3900, 1000],
  ])
  const data = [tile([straight({ class: 'path' }), detour])]
  const start = place(100, 1000)
  const end = place(3900, 1000)
  assert.equal(streetPath(data, start, end, 'walk').length, 2)
  const driving = streetPath(data, start, end, 'car')
  assert.ok(driving.some(([lat]) => lat < place(0, 2000).lat))
})

test('The shorter branch wins even when the longer branch is listed first', () => {
  const fork = [900, 1000]
  const join = [3100, 1000]
  const data = [
    tile([
      line([[100, 1000], fork]),
      line([fork, [2000, 3000], join]),
      line([fork, [2000, 750], join]),
      line([join, [3900, 1000]]),
    ]),
  ]
  const path = streetPath(data, a, b, 'car')
  assert.ok(path.some(([lat]) => Math.abs(lat - place(0, 750).lat) < 1e-8))
  assert.ok(path.every(([lat]) => lat > place(0, 2000).lat))
})

test('A disconnected spur falls back to a nearby connected road within the snap radius', () => {
  const spur = line([
    [100, 1000],
    [750, 1000],
  ])
  const road = line([
    [100, 1300],
    [3900, 1300],
  ])
  const data = [tile([spur, road])]
  const path = streetPath(data, a, b, 'walk')
  assert.ok(path.some(([lat]) => Math.abs(lat - place(0, 1300).lat) < 1e-8))
  assert.equal(streetPath(data, a, place(3700, 1800), 'walk'), null)
  assert.equal(streetPath(data, place(300, 500), b, 'walk'), null)
})

test('Unconnected crossings and missing street geometry return null', () => {
  const crossing = line(
    [
      [2000, 100],
      [2000, 3500],
    ],
    { brunnel: 'bridge' },
  )
  const data = tile([straight(), crossing])
  assert.equal(streetPath([data], a, place(2000, 3200), 'car'), null)
  assert.equal(streetPath([], a, b, 'walk'), null)
  assert.equal(streetPath([tile([])], a, b, 'car'), null)
  assert.equal(streetPath([{ ...data, z: 10 }], a, b, 'walk'), null)
  assert.equal(streetPath([data], a, b, 'metro'), null)
})
