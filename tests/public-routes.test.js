import { test } from 'node:test'
import assert from 'node:assert/strict'
import { gzipSync } from 'node:zlib'
import { publication, getRoute, listRoutes } from '../src/public-routes.js'

const api = 'https://api.github.com/repos/annncatto/roam/issues'
const page = 'https://github.com/annncatto/roam/issues'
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

test('A short itinerary creates a readable GitHub form without posting anything', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', () => assert.fail('publication must stay local'))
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

test('Untrusted place text cannot create mentions or Markdown, and round-trips intact', async (t) => {
  const sample = structuredClone(trip)
  sample.city.name = '京都 @someone\n#123'
  sample.days[0][0].name = '@user [link](https://example.org)\n<!-- injected -->\n#9'
  const { title, body } = await publication(sample)
  assert.doesNotMatch(title + body.split('<!--')[0], /[@#\[\]<>:]/)
  assert.equal(body.match(/<!--/g).length, 1)
  const signal = new AbortController().signal
  t.mock.method(globalThis, 'fetch', (url, opts) => {
    assert.equal(url, api + '/7')
    assert.equal(opts.credentials, 'omit')
    assert.equal(opts.signal, signal)
    assert.equal(opts.method || 'GET', 'GET')
    assert.equal(new Headers(opts.headers).has('authorization'), false)
    return Response.json({
      number: 7,
      title,
      body: body.replaceAll('\n', '\r\n'),
      user: { login: 'visitor' },
      html_url: 'https://example.org/',
    })
  })
  assert.deepEqual(await getRoute('7', signal), {
    trip: sample,
    author: 'visitor',
    number: 7,
    url: page + '/7',
  })
})

test('A long real-shaped GPS track switches to manual paste without losing points or marks', async (t) => {
  const sample = drive(11000)
  const draft = await publication(sample)
  const url = new URL(draft.url)
  assert.equal(draft.copy, true)
  assert.deepEqual([...url.searchParams.keys()], ['title'])
  assert.equal(url.searchParams.get('title'), draft.title)
  assert.ok(draft.body.length <= 60000)
  assert.match(draft.body, /自驾轨迹.*1 个标记/)
  t.mock.method(globalThis, 'fetch', () => Response.json({ ...draft, number: 8, user: null }))
  assert.deepEqual((await getRoute(8)).trip, sample)
})

test('A page skips PRs, closed or unrelated issues, invalid records and oversized decompression', async (t) => {
  const draft = await publication(trip)
  const issue = { ...draft, number: 18, user: { login: 'traveler' }, state: 'open' }
  const payload = (data) =>
    draft.body.replace(/:v1:.* -->/, ':v1:' + gzipSync(data).toString('base64') + ' -->')
  const inflated = JSON.stringify({ ...trip, journal: 'a'.repeat(1024 * 1024) })
  const rows = [
    null,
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
  const signal = new AbortController().signal
  t.mock.method(globalThis, 'fetch', (url, options) => {
    const parsed = new URL(url)
    assert.equal(parsed.origin + parsed.pathname, api)
    assert.equal(parsed.searchParams.get('state'), 'open')
    assert.equal(options.signal, signal)
    assert.equal(options.credentials, 'omit')
    if (parsed.searchParams.get('page') === '2')
      return Response.json(rows, { headers: { Link: '<https://api.github.com/next>; rel="next"' } })
    return Response.json([], { headers: { Link: '<https://api.github.com/prev>; rel="prev"' } })
  })
  assert.deepEqual(await listRoutes(2, signal), {
    items: [{ trip, author: 'traveler', number: 18, url: page + '/18' }],
    more: true,
  })
  assert.deepEqual(await listRoutes(3, signal), { items: [], more: false })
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

test('Invalid identifiers never make requests and inaccessible routes do not appear valid', async (t) => {
  const mock = t.mock.method(globalThis, 'fetch', () => Response.json({}, { status: 404 }))
  await assert.rejects(getRoute('2?foo=1'), /路线/)
  await assert.rejects(getRoute(-1), /路线/)
  await assert.rejects(listRoutes(1.5), /页码/)
  assert.equal(mock.mock.callCount(), 0)
  await assert.rejects(getRoute(1), /路线/)
  mock.mock.mockImplementation(() => Response.json({}, { status: 429 }))
  await assert.rejects(listRoutes(), /稍后/)
  mock.mock.mockImplementation(() => Response.json({ number: 1, title: 'Issue' }))
  await assert.rejects(getRoute(1), /路线/)
})
