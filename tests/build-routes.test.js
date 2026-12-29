import { test } from 'node:test'
import assert from 'node:assert/strict'
import { copyFile, mkdir, mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { buildRoutes, collectRoutes } from '../scripts/build-routes.mjs'
import { checkReceipts } from '../scripts/route-receipts.mjs'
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

test('A complete snapshot follows pagination on GitHub only and republishes only normalized data', async () => {
  const first = await issue(3)
  const second = await issue(8, { ...trip, tracks: [] })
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
    index.items.map(({ number, title, author }) => [number, title, author]),
    [
      [8, second.title, 'traveler'],
      [3, first.title, 'traveler'],
    ],
  )
  assert.doesNotMatch(JSON.stringify(index.items), /unpublished|fixture-token|日落/)
  assert.equal((await decode(index.items[0])).trip.days[0][0].note, '日落')
  assert.deepEqual((await decode(index.items[1])).trip.tracks[0].segments, trip.tracks[0].segments)
  assert.deepEqual(
    index.receipts.map((r) => r.number),
    [3, 8],
  )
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

test('An empty archive excludes submissions that were closed before review', async (t) => {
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
  const two = await issue(2, { ...trip, tracks: [] })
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

test('A published trip survives Issue closure, edits and a completely offline rebuild', async (t) => {
  const output = await destination(t)
  const archiveDir = join(output, '..', '..', 'archive')
  const stage = join(output, '..', '..', 'stage')
  const githubOutput = join(output, '..', '..', 'outputs')
  const submission = await issue(7, { ...trip, id: 'private-id', extras: 'private-extra' })
  const duplicate = await issue(9, { ...trip, id: 'independent-copy' })
  const request = async () => response([submission, duplicate])
  const options = { output, archiveDir, stage, githubOutput, request }
  assert.equal(await buildRoutes(options), 1)
  assert.deepEqual((await readdir(stage)).sort(), ['7.json', 'receipts.json'])
  const json = await readFile(join(stage, '7.json'), 'utf8')
  assert.doesNotMatch(json, /private-|unpublished-|yaoye-route:v1|token/)
  const saved = JSON.parse(json)
  assert.equal(saved.roam, 1)
  assert.equal(saved.author, 'traveler')
  assert.equal(saved.number, 7)
  assert.equal(saved.trips.length, 1)
  assert.equal(saved.trips[0].days[0][0].note, '日落')
  assert.equal(await readFile(githubOutput, 'utf8'), 'reviewed=true\nchanged=true\n')
  const receipts = JSON.parse(await readFile(join(stage, 'receipts.json')))
  assert.deepEqual(
    receipts.map((r) => [r.number, r.route]),
    [
      [7, 7],
      [9, 7],
    ],
  )
  const before = await readFile(output, 'utf8')
  await mkdir(archiveDir)
  await copyFile(join(stage, '7.json'), join(archiveDir, '7.json'))
  const retry = await collectRoutes({ archiveDir, request })
  assert.deepEqual(retry.additions, [])
  assert.deepEqual(retry.receipts, receipts)
  const edited = await issue(7, { ...trip, tracks: [] })
  const later = await collectRoutes({ archiveDir, request: async () => response([edited]) })
  assert.deepEqual(later.receipts, [])
  assert.deepEqual(later.items, retry.items)
  for (const review of [true, false]) {
    await buildRoutes({
      output,
      archiveDir,
      review,
      request: async () => {
        assert.equal(review, true)
        return response([{ ...submission, state: 'closed' }])
      },
    })
    assert.equal(await readFile(output, 'utf8'), before)
    assert.equal(JSON.parse(await readFile(join(output, '..', 'home.json'))).items[0].number, 7)
  }
})

test('Unrelated Issues, bad coordinates, empty or inconsistent routes never get receipts', async () => {
  const valid = await issue(8)
  const { additions, receipts } = await collectRoutes({
    request: async () =>
      response([
        { ...valid, number: 1, title: 'Bug' },
        { ...valid, number: 2, body: 'Bug report\n' + valid.body },
        { ...valid, number: 3, body: valid.body + '\nAnother message' },
        await issue(4, { ...trip, days: [[]] }),
        await issue(5, { ...trip, days: [[{ name: 'x', lat: 92, lon: 120 }]] }),
        await issue(6, { ...trip, end: '2027-02-14' }),
        { ...valid, number: 7, pull_request: {} },
        { ...valid, number: 10, user: { login: 'bad user' } },
        { ...valid, number: 11, body: valid.body.replace('日落', '笔记').replace('栈桥', '别处') },
        { ...valid, number: 12, body: valid.body.replace(':v1:', ':v2:') },
        { ...valid, number: 13, body: valid.body + valid.body },
        { ...valid, number: 14, state: 'closed' },
        valid,
      ]),
  })
  assert.deepEqual(
    additions.map((a) => a.number),
    [8],
  )
  assert.deepEqual(
    receipts.map((r) => r.number),
    [8],
  )
})

test('Finalization rechecks each Issue and skips changed, closed, moved or missing submissions', async () => {
  const input = await Promise.all([1, 2, 3, 4, 5, 6, 7, 8].map((n) => issue(n)))
  const { receipts } = await collectRoutes({ request: async () => response(input) })
  const closed = []
  const request = async (url, opts) => {
    assert.ok(url.startsWith('https://api.github.com/repos/annncatto/yaoye/issues/'))
    assert.equal(opts.redirect, opts.method === 'PATCH' ? 'error' : 'manual')
    assert.equal(opts.headers.Authorization, 'Bearer fixture-token')
    const n = Number(url.split('/').at(-1))
    if (opts.method === 'PATCH') {
      assert.deepEqual(JSON.parse(opts.body), { state: 'closed', state_reason: 'completed' })
      closed.push(n)
      return Response.json({ state: 'closed' })
    }
    if (n === 2) return new Response(null, { status: 404 })
    if (n === 8) return Response.redirect('https://other.invalid', 301)
    const changes = [
      {},
      {},
      {},
      { title: 'Edited' },
      { state: 'closed' },
      { body: 'replaced' },
      { pull_request: {} },
      { user: { login: 'elsewhere' } },
    ]
    return Response.json({ ...input[n - 1], ...changes[n] })
  }
  await checkReceipts(receipts.slice(0, 1), { request, token: 'fixture-token' })
  await assert.rejects(
    checkReceipts(receipts.slice(2, 3), { request, token: 'fixture-token' }),
    /changed/,
  )
  assert.deepEqual(closed, [])
  await checkReceipts(receipts, { request, close: true, token: 'fixture-token' })
  assert.deepEqual(closed, [1])
  await assert.rejects(
    checkReceipts(receipts, {
      close: true,
      request: async () => new Response(null, { status: 403 }),
      token: 'fixture-token',
    }),
    /403/,
  )
})
