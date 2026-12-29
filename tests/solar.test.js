import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sunlight, solarPreview } from '../src/solar.js'
import { stopSymbol } from '../src/scene.js'

test('the sun rises in the morning and sets on the other side of the skyline', () => {
  const city = { lat: 31.23, lon: 121.476 }
  const dawn = sunlight(city, Date.parse('2026-12-28T23:05Z'))
  const noon = sunlight(city, Date.parse('2026-12-29T04:00Z'))
  const dusk = sunlight(city, Date.parse('2026-12-29T08:52Z'))
  assert.ok(dawn.phase < noon.phase && noon.phase < dusk.phase)
  assert.ok(noon.rise > dawn.rise && noon.rise > dusk.rise)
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

test('a low winter sun crosses the whole scene and dips behind the skyline at both ends', () => {
  const sample = solarPreview({ lat: 31.23, lon: 121.476 }, Date.parse('2026-12-29T04:00Z'))
  const dawn = sample(0.2),
    noon = sample(0.5),
    dusk = sample(0.8)
  assert.ok(dawn.phase < 0.05 && dusk.phase > 0.95)
  assert.ok(Math.abs(noon.phase - 0.5) < 1e-9)
  assert.ok(dawn.rise < 0.1 && dusk.rise < 0.1)
  assert.equal(noon.rise, 1)
  assert.ok(dawn.twilight > 0.8 && dusk.twilight > 0.8)
  assert.equal(noon.twilight, 0)
  assert.equal(sample(0).sun, 0)
  assert.equal(sample(1).sun, 0)
  assert.ok(sample(0.16).sink > 0 && sample(0.84).sink > 0)
  for (let i = 1; i <= 100; i++) {
    const a = sample((i - 1) / 100),
      b = sample(i / 100)
    assert.ok(b.phase >= a.phase)
    assert.ok(i <= 50 ? b.rise >= a.rise : b.rise <= a.rise)
  }
})
test('the short preview respects continuous summer daylight and polar night', () => {
  for (const lat of [80, -80, 90, -90]) {
    const sample = solarPreview({ lat, lon: 30 }, Date.parse('2026-06-21T12:00Z'))
    for (const t of [0, 0.25, 0.5, 0.75, 1]) {
      const sky = sample(t)
      assert.ok(Object.values(sky).every(Number.isFinite))
      assert.equal(sky.sun, lat > 0 ? 1 : 0)
    }
  }
})
