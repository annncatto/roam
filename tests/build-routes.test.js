import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { buildRoutes, collectRoutes } from '../scripts/build-routes.mjs'
import { decode, publication } from '../src/public-routes.js'

const trip = {
  id: 'demo',
  city: { name: '青岛', lat: 36.07, lon: 120.38, zoom: 12 },
  start: '2027-02-01',
  end: '2027-02-01',
  day: 0,
  hotels: [],
  days: [[{ name: '栈桥', lat: 36.06, lon: 120.32, note: '日落' }]],
  tracks: [
    {
      day: 0,
      started: 2000,
      ended: 5000,
      segments: [
        [
          [36.06, 120.32, 2000],
          [36.0601, 120.3201, 4000],
        ],
      ],
      marks: [],
      meters: 14,
    },
  ],
}

async function issue(number, data = trip) {
  const { title, body } = await publication(data)
  return {
    state: 'open',
    number,
    title,
    body: body.replaceAll('\n', '\r\n'),
    user: { login: 'traveler', avatar_url: 'unpublished-avatar' },
    comments: ['unpublished-comment'],
    assignees: [{ login: 'unpublished-assignee' }],
  }
}
const response = (rows, more = false) =>
  Response.json(rows, {
    headers: more ? { Link: '<https://other.invalid/?page=2>; rel="next"' } : {},
  })
async function destination(t) {
  const dir = await mkdtemp(join(tmpdir(), 'yaoye-routes-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  return join(dir, 'routes', 'index.json')
}

test('A complete snapshot follows pagination on GitHub only and preserves compressed Issue text', async () => {
  const first = await issue(3)
  const second = await issue(8)
  const pages = []
  const index = await collectRoutes({
    token: 'fixture-token',
    request: async (url, options) => {
      const u = new URL(url)
      assert.equal(u.origin + u.pathname, 'https://api.github.com/repos/annncatto/yaoye/issues')
      assert.equal(u.searchParams.get('state'), 'open')
      assert.equal(u.searchParams.get('per_page'), '100')
      assert.equal(u.searchParams.get('direction'), 'asc')
      assert.equal(options.redirect, 'error')
      assert.equal(new Headers(options.headers).get('authorization'), 'Bearer fixture-token')
      pages.push(u.searchParams.get('page'))
      if (pages.length === 1) return response([first, { ...first, number: 5, pull_request: {} }], true)
      return response([first, second])
    },
  })
  assert.deepEqual(pages, ['1', '2'])
  assert.deepEqual(
    index.items,
    [second, first].map(({ number, title, body }) => ({
      number,
      title,
      body,
      author: 'traveler',
    })),
  )
  assert.doesNotMatch(JSON.stringify(index), /unpublished|fixture-token|日落/)
  assert.deepEqual((await decode(index.items[0])).trip, trip)
  assert.deepEqual(
    index.previews.map((p) => p.number),
    [8, 3],
  )
  assert.doesNotMatch(
    JSON.stringify(index.previews),
    /栈桥|日落|segments|marks|yaoye-route|body|2027-02-01T/,
  )
})

test('An unauthenticated snapshot skips closed, unrelated, malformed and unsafe routes independently', async () => {
  const valid = await issue(12)
  const bad = (number, payload) => ({
    ...valid,
    number,
    body: '<!-- yaoye-route:v1:' + gzipSync(payload).toString('base64') + ' -->',
  })
  const { items } = await collectRoutes({
    request: async (url, options) => {
      assert.equal(new Headers(options.headers).has('authorization'), false)
      return response([
        null,
        { ...valid, number: 1, state: 'closed' },
        { ...valid, number: 2, title: 'Feature request' },
        { ...valid, number: 3, body: '<!-- yaoye-route:v1:AAAA -->' },
        bad(4, '{'),
        bad(5, JSON.stringify({ ...trip, note: 'a'.repeat(1024 * 1024) })),
        await issue(6, { ...trip, city: { ...trip.city, lat: 100 } }),
        await issue(7, { ...trip, days: [[{ name: '无坐标' }]] }),
        { ...valid, number: 8, body: 'x'.repeat(66000) },
        valid,
      ])
    },
  })
  assert.deepEqual(
    items.map(({ number }) => number),
    [12],
  )
})

test('Zero open routes writes an empty index, including after closing the last route', async (t) => {
  const output = await destination(t)
  const one = await issue(1)
  for (const rows of [[], [one], [{ ...one, state: 'closed' }]]) {
    await buildRoutes({ output, request: async () => response(rows) })
    const data = JSON.parse(await readFile(output, 'utf8'))
    const home = JSON.parse(await readFile(join(output, '..', 'home.json')))
    assert.deepEqual(
      home.items.map((r) => r.number),
      data.items.map((r) => r.number),
    )
    if (rows[0]?.state === 'open') assert.equal(data.items.length, 1)
    else assert.deepEqual(data, { items: [] })
  }
})

test('Errors on later pages leave the entire previous file untouched', async (t) => {
  const output = await destination(t)
  const one = await issue(1)
  await buildRoutes({ output, request: async () => response([one]) })
  const before = await readFile(output, 'utf8')
  for (const fail of [
    () => new Response(null, { status: 403 }),
    () => new Response(null, { status: 429 }),
    () => new Response(null, { status: 502 }),
    () => Response.json({ message: 'invalid' }),
    () => new Response('{'),
    () => response([], true),
    () => {
      throw Error('offline')
    },
  ]) {
    const request = async (url) =>
      new URL(url).searchParams.get('page') === '1' ? response([{ ...one, number: 2 }], true) : fail()
    await assert.rejects(buildRoutes({ output, request }))
    assert.equal(await readFile(output, 'utf8'), before)
  }
  assert.deepEqual((await readdir(join(output, '..'))).sort(), ['home.json', 'index.json'])
  assert.deepEqual(
    JSON.parse(await readFile(join(output, '..', 'home.json'))).items.map((p) => p.number),
    [1],
  )
})

test('Concurrent rebuilds cannot restore a route closed during a slow refresh', async (t) => {
  const output = await destination(t)
  const one = await issue(1)
  const two = await issue(2)
  const slow = Promise.withResolvers()
  const first = buildRoutes({ output, request: () => slow.promise })
  const second = buildRoutes({ output, request: async () => response([two]) })
  await new Promise((resolve) => setImmediate(resolve))
  slow.resolve(response([one, two]))
  assert.deepEqual(await Promise.all([first, second]), [2, 1])
  const data = JSON.parse(await readFile(output, 'utf8'))
  assert.deepEqual(
    data.items.map((item) => item.number),
    [2],
  )
})

test('Home previews keep separate day paths and bound long routes to thumbnail pixels', async () => {
  const route = {
    ...trip,
    tracks: [],
    end: '2027-02-02',
    days: [0, 1].map((d) =>
      Array.from({ length: 300 }, (_, i) => ({
        name: '站' + i,
        lat: 36.07 + d * 0.05,
        lon: 120.3 + i / 3000,
      })),
    ),
  }
  const row = await issue(9, route)
  const {
    previews: [preview],
  } = await collectRoutes({ request: async () => response([row]) })
  assert.equal(preview.days, 2)
  assert.equal(preview.stops, 600)
  assert.equal(preview.city, '青岛')
  assert.equal(preview.author, 'traveler')
  assert.equal(preview.path.match(/M/g).length, 2)
  assert.ok(preview.path.match(/[ML]/g).length <= 96)
  assert.ok(preview.dots.length > 0 && preview.dots.length <= 16)
  assert.ok(preview.dots.every(([x, y]) => x >= 0 && x <= 80 && y >= 0 && y <= 48))
  assert.ok(JSON.stringify(preview).length < 1024)
})
