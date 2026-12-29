import { beforeEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { gunzipSync, gzipSync } from 'node:zlib'
import { build } from '../src/itinerary.js'
import { encodePath } from '../src/leg-path.js'
import { decode, publication, getRoute, listRoutes } from '../src/public-routes.js'

const page = 'https://github.com/annncatto/yaoye/issues'

beforeEach((t) => {
  t.mock.method(globalThis, 'fetch', () => assert.fail('Unexpected network request'))
})

function mockIndex(items, signal) {
  fetch.mock.mockImplementation((url, opts) => {
    assert.equal(url, './routes/index.json')
    assert.equal(opts.credentials, 'omit')
    assert.equal(opts.cache, 'no-cache')
    assert.equal(opts.signal, signal)
    assert.equal(opts.method || 'GET', 'GET')
    assert.equal(new Headers(opts.headers).has('authorization'), false)
    return Response.json({ items })
  })
}

const trip = {
  id: 'example',
  city: { name: '京都', lat: 35, lon: 135, zoom: 12 },
  start: '2028-10-05',
  end: '2028-10-06',
  days: [[{ name: '京都站', time: '07:38', remind: 15, note: '秋日，赏枫 🍁' }], [{ name: '鸭川' }]],
  hotels: [],
  day: 0,
}
function drive(points) {
  const started = 1854352000000
  const segments = [
    Array.from({ length: points }, (_, i) => [
      +(35.02 + Math.sin(i / 8) * 0.001).toFixed(6),
      +(135.76 + i * 0.0001).toFixed(6),
      started + i * 1000,
    ]),
  ]
  const marks = [{ lat: 35.02, lon: 135.76, at: started, name: '观景台', note: '晚霞\n日落' }]
  return {
    ...trip,
    tracks: [{ started, ended: started + points * 1000, day: 0, segments, marks, meters: 12 * points }],
  }
}

test('A short itinerary creates a readable GitHub form without posting anything', async () => {
  const draft = await publication(trip)
  const url = new URL(draft.url)
  assert.equal(url.origin + url.pathname, page + '/new')
  assert.equal(url.searchParams.get('title'), draft.title)
  assert.equal(url.searchParams.get('body'), draft.body)
  assert.ok(!draft.copy && draft.url.length <= 2000)
  assert.match(draft.title, /京都/)
  assert.match(draft.body, /第 1 天.*京都站/)
  assert.match(draft.body, /第 2 天.*鸭川/)
  assert.doesNotMatch(draft.body, /赏枫/)
  assert.equal(fetch.mock.callCount(), 0)
})

async function snapshot(sample) {
  const before = structuredClone(sample)
  const draft = await publication(sample)
  assert.deepEqual(sample, before)
  // Check what actually leaves the device, before any import-time filtering.
  const payload = /<!-- yaoye-route:v1:(\S+) -->/.exec(draft.body)[1]
  return JSON.parse(gunzipSync(Buffer.from(payload, 'base64')))
}
const station = { id: 'station', name: '京都站', kind: 'station', lat: 34.98, lon: 135.76 }
const hotel = { id: 'inn', name: '旅馆', kind: 'hotel', lat: 35.01, lon: 135.74 }

test('Removed stations and hotels stay local, even when the same place has another booking', async () => {
  const other = { ...hotel, name: '移除的住宿', id: 'other', lat: 35.0123 }
  const sample = build(trip.city, {
    start: trip.start,
    end: '2028-10-08',
    arrival: { ...station, time: '07:10', remind: 10 },
    departure: { ...station, time: '20:45', remind: 30 },
    hotels: [hotel, other, hotel],
  })
  assert.deepEqual(await snapshot(sample), sample)
  sample.source = { number: 99, author: 'original' }
  sample.notified = { arrival: '2028-10-05T07:10' }
  sample.days[0] = []
  sample.days[1] = []
  sample.days[2] = []
  const published = await snapshot(sample)
  assert.equal(published.arrival, null)
  assert.deepEqual(published.departure, sample.departure)
  assert.deepEqual(published.hotels, [null, null, hotel])
  assert.deepEqual(published.days, sample.days)
  assert.doesNotMatch(JSON.stringify(published), /移除的住宿|35\.0123|07:10|notified|source|original/)
})

test('Day-use hotels, reordered bookings and current journals stay in the shared itinerary', async () => {
  const sample = build(trip.city, {
    start: trip.start,
    end: trip.start,
    arrival: station,
    departure: station,
    hotels: [hotel],
  })
  sample.days[0].reverse()
  sample.days[0][1].note = '今天的记录'
  sample.days[0][1].visited = true
  assert.deepEqual(await snapshot(sample), sample)
  sample.days[0].splice(0, 2)
  const published = await snapshot(sample)
  assert.deepEqual(published.arrival, station)
  assert.equal(published.departure, null)
  assert.deepEqual(published.hotels, [null])
})

test('Only matching street geometry and directed leg choices leave the device', async () => {
  const roadPath = encodePath([
    [station.lat, station.lon],
    [hotel.lat, hotel.lon],
  ])
  const leg = { ...hotel, mode: 'car', from: station.id, road: true }
  const stale = { from: 'rail35.0123,135.711', mode: 'walk', road: true, roadPath }
  const sample = build(trip.city, {
    start: trip.start,
    end: trip.start,
    arrival: station,
    hotels: [hotel],
  })
  sample.arrival = { ...sample.arrival, ...stale }
  sample.hotels[0] = { ...sample.hotels[0], ...stale }
  const [start, stay] = sample.days[0]
  sample.days[0] = [
    { ...start, ...stale },
    { ...stay, ...stale },
  ]
  const published = await snapshot(sample)
  assert.deepEqual(published.days[0], [start, stay])
  assert.deepEqual(published.arrival, station)
  assert.deepEqual(published.hotels, [hotel])
  const stops = async (a, b) =>
    (await snapshot({ ...trip, days: [[a, { ...b, roadPath }], []] })).days[0]
  assert.deepEqual(await stops(station, leg), [station, { ...leg, roadPath }])
  const moved = { ...station, lat: 34.97 }
  assert.deepEqual(await stops(moved, leg), [moved, leg])
  for (const choice of [
    { ...leg, road: false },
    { ...leg, mode: 'metro' },
  ])
    assert.deepEqual(await stops(station, choice), [station, choice])
})

test('Pasted data lines allow a little horizontal whitespace but no other text', async () => {
  const { title, body } = await publication(trip)
  const padded = body.replace('<!--', ' \t　<!--').replaceAll('\n', '\r\n') + '\u00a0 \t\r\n'
  assert.deepEqual((await decode({ number: 7, title, body: padded })).trip, trip)
  for (const invalid of [body + 'x', body.replace('<!--', 'text <!--'), body.replace('v1:', 'v1: ')])
    assert.equal(await decode({ number: 7, title, body: invalid }), null)
})

test('Untrusted place text cannot create mentions or Markdown, and round-trips intact', async () => {
  const sample = structuredClone(trip)
  sample.city.name = '京都 @someone\n#123'
  sample.days[0][0].name = '@user [link](https://example.org)\n<!-- injected -->\n#9'
  const { title, body } = await publication(sample)
  assert.doesNotMatch(title + body.split('<!--')[0], /[@#\[\]<>:]/)
  assert.equal(body.match(/<!--/g).length, 1)
  const issue = {
    number: 7,
    title,
    body: body.replaceAll('\n', '\r\n'),
    user: { login: 'visitor' },
    html_url: 'https://example.org/',
  }
  assert.deepEqual(await decode(issue), {
    trip: sample,
    author: 'visitor',
    number: 7,
    url: page + '/7',
  })
  assert.equal((await decode({ ...issue, user: { login: '<img src=x>' } })).author, 'GitHub')
})

test('List and direct links read only the static index, preserving author and Issue identity', async () => {
  const signal = new AbortController().signal
  const { title, body } = await publication(trip)
  const rows = [
    { title, body, number: 18, author: 'traveler' },
    { title, body, number: 7, author: 'visitor', user: { login: 'untrusted' } },
  ]
  const expected = rows.map(({ author, number }) => ({ trip, author, number, url: page + '/' + number }))
  mockIndex(rows, signal)
  assert.deepEqual(await listRoutes(signal), expected)
  assert.deepEqual(await getRoute('7', signal), expected[1])
  assert.equal(fetch.mock.callCount(), 2)
  mockIndex([], signal)
  assert.deepEqual(await listRoutes(signal), [])
  await assert.rejects(getRoute(7, signal), /路线/)
})

test('A long real-shaped GPS track switches to manual paste without losing points or marks', async () => {
  const sample = drive(11000)
  const draft = await publication(sample)
  const url = new URL(draft.url)
  assert.equal(draft.copy, true)
  assert.deepEqual([...url.searchParams.keys()], ['title'])
  assert.equal(url.searchParams.get('title'), draft.title)
  assert.ok(draft.body.length <= 60000)
  assert.match(draft.body, /自驾轨迹.*1 个标记/)
  mockIndex([{ ...draft, number: 8, author: null }])
  assert.deepEqual((await getRoute(8)).trip, sample)
})

test('The static index skips PRs, closed or unrelated issues, invalid records and oversized decompression', async () => {
  const draft = await publication(trip)
  const issue = { ...draft, number: 18, author: 'traveler', state: 'open' }
  const payload = (data) =>
    draft.body.replace(/:v1:.* -->/, ':v1:' + gzipSync(data).toString('base64') + ' -->')
  const inflated = JSON.stringify({ ...trip, journal: 'a'.repeat(1024 * 1024) })
  const rows = [
    null,
    { ...issue, number: 0 },
    { ...issue, number: '18' },
    { ...issue, pull_request: {} },
    { ...issue, title: 'Bug' },
    { ...issue, state: 'closed' },
    { ...issue, body: 'Not a route' },
    { ...issue, body: draft.body.replace('v1:', 'v9:') },
    { ...issue, body: draft.body.replace(/:v1:.* -->/, ':v1:AAAA -->') },
    { ...issue, body: payload('{') },
    { ...issue, body: payload(inflated) },
    { ...issue, body: ' '.repeat(60000) + draft.body },
    issue,
  ]
  mockIndex(rows)
  assert.deepEqual(await listRoutes(), [{ trip, author: 'traveler', number: 18, url: page + '/18' }])
})

test('GPS offsets reset per segment and high-precision imported coordinates stay untouched', async () => {
  const sample = drive(4)
  const track = sample.tracks[0]
  track.segments.push(track.segments[0].splice(2))
  const imported = structuredClone(track)
  imported.segments[1][0][0] = -25.123456789
  sample.tracks.push(imported)
  const before = structuredClone(sample)
  const draft = await publication(sample)
  assert.deepEqual(sample, before)
  const encoded = /<!-- yaoye-route:v1:(\S+) -->/.exec(draft.body)[1]
  const { tracks } = JSON.parse(gunzipSync(Buffer.from(encoded, 'base64')))
  assert.equal(tracks[0].segments, undefined)
  assert.deepEqual(tracks[0].offsets[1].slice(0, 3), [35020247, 135760200, 2000])
  assert.deepEqual(tracks[1].segments, imported.segments)
  assert.deepEqual((await decode({ ...draft, number: 10 })).trip, before)
})

test('Malformed GPS offsets never reach the map', async () => {
  const { title } = await publication(trip)
  for (const offsets of [
    true,
    [[1, 2]],
    [[0, 0, 0.1]],
    [[90000001, 0, 0]],
    [[0, 180000000, 0, 0, 1, 0]],
    [[0, 0, Number.MAX_SAFE_INTEGER]],
  ]) {
    const data = JSON.stringify({ ...trip, tracks: [{ started: 1000, offsets }] })
    const body = '<!-- yaoye-route:v1:' + gzipSync(data).toString('base64') + ' -->'
    assert.equal(await decode({ title, body, number: 1 }), null)
  }
})

test('Oversized routes direct the publisher to backups instead of truncating JSON or geometry', async () => {
  await assert.rejects(publication({ ...trip, journal: 'a'.repeat(1024 * 1024) }), /导出旅行备份/)
  const many = drive(11000)
  for (const [i, p] of many.tracks[0].segments[0].entries()) {
    p[0] += Math.sin(i / 3) * 0.00001
    p[1] += Math.sin(i / 4) * 0.00001
  }
  assert.ok(Buffer.byteLength(JSON.stringify(many)) < 1024 * 1024)
  await assert.rejects(publication(many), /导出旅行备份/)
})

test('Invalid identifiers never fetch the index and missing or malformed indexes fail clearly', async () => {
  for (const id of ['2?foo=1', -1, 0, 1.5, Number.MAX_SAFE_INTEGER + 1])
    await assert.rejects(getRoute(id), /路线/)
  assert.equal(fetch.mock.callCount(), 0)
  fetch.mock.mockImplementation(() => Response.json({}, { status: 404 }))
  await assert.rejects(getRoute(1), /暂时无法读取公开路线/)
  fetch.mock.mockImplementation(() => Response.json({ items: {} }))
  await assert.rejects(listRoutes(), /无法读取路线列表/)
  mockIndex([{ number: 1, title: 'Issue' }])
  await assert.rejects(getRoute(1), /路线/)
})

test('Cancelling an in-flight list prevents decoding pending routes', async () => {
  const controller = new AbortController()
  mockIndex([{ number: 1 }], controller.signal)
  const loading = listRoutes(controller.signal)
  controller.abort()
  await assert.rejects(loading, { name: 'AbortError' })
})
