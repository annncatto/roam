import { test } from 'node:test'
import assert from 'node:assert/strict'
import { appendFix, cleanTracks, lastFix, newTrack } from '../src/track.js'

const start = 1800000000000
function fix(ms, lon = 0, lat = 0, accuracy = 5) {
  return { timestamp: start + ms, coords: { latitude: lat, longitude: lon, accuracy } }
}
const mark = { lat: 30, lon: 121, at: start + 5000, name: '观景台', note: '落日' }

test('First fix accepts a fresh cached location, then rejects stale, invalid or late updates', () => {
  const track = newTrack(2, start)
  assert.equal(lastFix(track), null)
  for (const bad of [
    null,
    {},
    fix(-60000),
    fix(NaN),
    fix(0, 181),
    fix(0, 120, -91),
    fix(0, Infinity),
    fix(0, '120'),
    fix(0, 0, 0, -1),
    fix(0, 0, 0, null),
  ])
    assert.equal(appendFix(track, bad), 'invalid')
  assert.equal(appendFix(track, fix(0, 0, 0, 120)), 'inaccurate')
  assert.deepEqual(track.segments, [])
  assert.equal(appendFix(track, fix(-1500, 121.12345678, 31.09876543)), 'accepted')
  assert.deepEqual(lastFix(track), [31.098765, 121.123457, start])
  assert.equal(appendFix(track, fix(0)), 'invalid')
  assert.equal(appendFix(track, fix(-100)), 'invalid')
  track.ended = start + 5000
  assert.equal(appendFix(track, fix(6000), true), 'invalid')
  assert.equal(track.segments.length, 1)
  assert.equal(track.meters, 0)
})

test('Parking jitter, coarse positions and a GPS jump never move the last reliable point', () => {
  const track = newTrack(0, start)
  appendFix(track, fix(0))
  assert.equal(appendFix(track, fix(200, 0.0001)), 'stationary')
  assert.equal(appendFix(track, fix(1000, 1)), 'inaccurate')
  assert.equal(appendFix(track, fix(2000, 0.0002, 0, 50)), 'stationary')
  for (let i = 3; i < 200; i++)
    assert.equal(appendFix(track, fix(i * 1000, 0.00004 * Math.sin(i))), 'stationary')
  assert.deepEqual(track.segments, [[[0, 0, start]]])
  assert.equal(track.meters, 0)
})

test('An outage or explicit resume creates a new segment without charging the gap', () => {
  const track = newTrack(0, start)
  appendFix(track, fix(0))
  appendFix(track, fix(10000, 0.001))
  assert.equal(appendFix(track, fix(200000, 2)), 'accepted')
  assert.equal(appendFix(track, fix(201000, 3), true), 'accepted')
  assert.equal(appendFix(track, fix(211000, 3.001)), 'accepted')
  assert.deepEqual(
    track.segments.map((s) => s.length),
    [2, 1, 2],
  )
  assert.ok(Math.abs(track.meters - 222.39) < 0.01)
  assert.deepEqual(lastFix(track), [0, 3.001, start + 211000])
})

test('A straight drive updates the tail in real time, keeping turns and U-turns', () => {
  const track = newTrack(0, start)
  for (let i = 0; i <= 60; i++) {
    const lon = i / 10000
    assert.equal(appendFix(track, fix(i * 1000, lon)), 'accepted')
    assert.deepEqual(lastFix(track), [0, lon, start + i * 1000])
  }
  assert.equal(track.segments[0].length, 7)
  appendFix(track, fix(61000, 0.006, 0.0001))
  appendFix(track, fix(62000, 0.006, 0))
  assert.equal(track.segments[0].length, 9)
  assert.ok(Math.abs(track.meters - 689.41) < 0.01)
  const [copy] = cleanTracks([track], 1)
  assert.deepEqual(copy.segments, track.segments)
  assert.ok(Math.abs(copy.meters - track.meters) < 1e-7)
})

test('Crossing the date line takes the short arc', () => {
  const track = newTrack(0, start)
  appendFix(track, fix(0, 179.9999, 60))
  assert.equal(appendFix(track, fix(2000, -179.9999, 60)), 'accepted')
  assert.ok(Math.abs(track.meters - 11.12) < 0.01)
})

test('Import validates samples, closes active recordings and recomputes only visible legs', () => {
  for (const raw of [undefined, {}, [null, {}, newTrack(0, start)]])
    assert.deepEqual(cleanTracks(raw, 1), [])
  const raw = {
    ...newTrack(4, start),
    segments: [
      false,
      [],
      [
        null,
        [0, 0, start, 123],
        [0, 8, start + 1000],
        [93, 1, start + 2000],
        [0, 0.001, start + 5000],
        [0, 0.002, start + 2000],
        [0, 50, start + 300000],
      ],
      [[0, 80, start + 301000]],
    ],
    meters: 999999,
    unwanted: 'extra',
  }
  const [clean] = cleanTracks([raw], 2)
  assert.equal(clean.day, 1)
  assert.equal(clean.ended, start + 301000)
  assert.ok(Math.abs(clean.meters - 111.195) < 0.01)
  assert.deepEqual(
    clean.segments.map((line) => line.length),
    [2, 1, 1],
  )
  assert.deepEqual(clean.segments[0][0], [0, 0, start])
  assert.equal('unwanted' in clean, false)
  assert.equal(raw.ended, null)
  assert.equal(raw.segments[2][1].length, 4)
})

test('A marker needs no GPS recording and later edits do not extend a completed drive', () => {
  const manual = { ...newTrack(1, start), marks: [mark] }
  const [clean] = cleanTracks([manual], 2)
  assert.deepEqual(clean, { ...manual, ended: mark.at })
  assert.notEqual(clean.marks[0], mark)
  assert.equal(lastFix(clean), null)
  const closed = newTrack(0, start)
  appendFix(closed, fix(0))
  closed.ended = start + 1000
  closed.marks = [
    mark,
    null,
    { ...mark, lat: 95 },
    { ...mark, at: 'today' },
    { ...mark, name: '海'.repeat(150), note: '浪'.repeat(3000) },
  ]
  const [restored] = cleanTracks([closed], 1)
  assert.equal(restored.ended, closed.ended)
  assert.equal(restored.marks.length, 2)
  assert.deepEqual(restored.marks[0], mark)
  assert.equal(restored.marks[1].name.length, 90)
  assert.equal(restored.marks[1].note.length, 2000)
})
