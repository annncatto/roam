import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sunlight } from '../src/solar.js'
import { stopSymbol } from '../src/scene.js'

test('the sun rises in the morning and sets on the other side of the skyline', () => {
  const city = { lat: 31.23, lon: 121.476 }
  const dawn = sunlight(city, Date.parse('2026-12-28T23:05Z'))
  const noon = sunlight(city, Date.parse('2026-12-29T04:00Z'))
  const dusk = sunlight(city, Date.parse('2026-12-29T08:52Z'))
  assert.ok(dawn.x < noon.x && noon.x < dusk.x)
  assert.ok(noon.y < dawn.y && noon.y < dusk.y)
  assert.ok(noon.altitude > 34 && noon.altitude < 37)
  assert.equal(noon.daylight, 1)
  assert.equal(noon.night, 0)
  assert.ok(dawn.daylight > 0 && dawn.daylight < 1)
})

test('the destination longitude determines day and night at the same instant', () => {
  const now = Date.parse('2028-03-20T12:07Z')
  const day = sunlight({ lat: 0, lon: 0 }, now)
  const night = sunlight({ lat: 0, lon: 180 }, now)
  assert.ok(day.altitude > 89)
  assert.ok(night.altitude < -89)
  assert.equal(day.sun, 1)
  assert.equal(night.sun, 0)
  assert.equal(night.night, 1)
  assert.equal(night.daylight, 0)
})

test('polar summer and winter never require a sunrise or sunset to exist', () => {
  const pole = { lat: 90, lon: 0 }
  assert.equal(sunlight(pole, Date.parse('2026-06-21T00:00Z')).daylight, 1)
  assert.equal(sunlight(pole, Date.parse('2026-12-21T12:00Z')).daylight, 0)
})

test('landmarks take precedence over the city prefix', () => {
  for (const [name, kind, expected] of [
    ['上海南京东路', 'spot', 'city'],
    ['中山路', 'spot', 'city'],
    ['上海博物馆', 'spot', 'museum'],
    ['外滩', 'spot', 'waterfront'],
    ['浦东国际机场', 'station', 'airport'],
    ['虹桥站', 'station', 'train'],
    ['香山公园', 'spot', 'hills'],
    ['海滨酒店', 'hotel', 'hotel'],
  ])
    assert.equal(stopSymbol({ name, kind }), expected, name)
})
