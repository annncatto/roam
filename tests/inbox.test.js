import { test } from 'node:test'
import assert from 'node:assert/strict'
import { inboxConfig, submitRoute } from '../src/inbox.js'
import { getRoute, guestOffset, publication, repo } from '../src/public-routes.js'
import { collectRoutes } from '../scripts/build-routes.mjs'

const env = {
  VITE_SUPABASE_URL: 'https://test-project.supabase.co/',
  VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_example',
}
const config = inboxConfig(env)
const trip = {
  id: 'guest',
  day: 0,
  city: { name: '杭州', lat: 30.25, lon: 120.15, zoom: 12 },
  start: '2027-05-12',
  end: '2027-05-12',
  days: [[{ name: '断桥', id: 'bridge', lat: 30.26, lon: 120.14, note: '看荷花' }]],
  hotels: [],
}
test('Inbox accepts only a full project URL and a publishable key', () => {
  assert.equal(inboxConfig({}), null)
  assert.equal(config.url, 'https://test-project.supabase.co/rest/v1/')
  for (const key of [undefined, '', 'sb_secret_example', 'legacy'])
    assert.throws(() => inboxConfig({ ...env, VITE_SUPABASE_PUBLISHABLE_KEY: key }))
  for (const url of [undefined, 'http://test.supabase.co', 'https://test.supabase.co.example.com'])
    assert.throws(() => inboxConfig({ ...env, VITE_SUPABASE_URL: url }))
})
test('Guest submissions require an affirmative receipt and do not follow redirects', async () => {
  await submitRoute(config, trip, async (url, options) => {
    assert.equal(url, config.url + 'rpc/submit_yaoye_route')
    assert.deepEqual(JSON.parse(options.body), { route: trip })
    assert.equal(options.headers.apikey, config.key)
    assert.equal(options.credentials, 'omit')
    assert.equal(options.redirect, 'error')
    assert.equal(options.referrerPolicy, 'no-referrer')
    assert.equal(options.method, 'POST')
    return Response.json(true)
  })
  for (const status of [200, 403, 429, 503]) {
    await assert.rejects(
      submitRoute(config, trip, async () => Response.json(false, { status })),
      /请稍后/,
    )
  }
  await assert.rejects(
    submitRoute(config, { ...trip, note: '行'.repeat(22000) }, () => assert.fail()),
    /行程太长/,
  )
})
test('Only reviewed submissions and the owner’s GitHub routes reach both snapshots', async (t) => {
  const issue = {
    number: 1,
    state: 'open',
    user: { login: repo.split('/')[0] },
    ...(await publication(trip)),
  }
  const pages = []
  const request = async (url, options) => {
    if (url.startsWith('https://api.github.com/')) {
      assert.equal(options.headers.apikey, undefined)
      return Response.json([issue, { ...issue, number: 2, user: { login: 'other' } }])
    }
    assert.deepEqual(options.headers, { apikey: config.key })
    const u = new URL(url)
    assert.equal(u.origin + u.pathname, config.url + 'yaoye_submissions')
    assert.equal(u.searchParams.get('status'), 'eq.approved')
    pages.push(u.searchParams.get('id'))
    if (pages.length > 1) return Response.json([])
    return Response.json([
      { id: 1, trip, status: 'pending' },
      { id: 2, trip, status: 'rejected' },
      {
        id: 3,
        trip: { ...trip, id: 'private', unrelated: 'ignored', source: { number: 12, author: 'other' } },
        status: 'approved',
      },
    ])
  }
  const { items, previews } = await collectRoutes({ inbox: config, token: 'github-test', request })
  assert.deepEqual(pages, ['gt.0', 'gt.3'])
  for (const rows of [items, previews])
    assert.deepEqual(
      rows.map((r) => r.number),
      [guestOffset + 3, 1],
    )
  assert.doesNotMatch(JSON.stringify(previews), /看荷花|断桥|private|ignored/)
  assert.doesNotMatch(JSON.stringify(items), /private|ignored|other/)
  t.mock.method(globalThis, 'fetch', async () => Response.json({ items }))
  const item = await getRoute(guestOffset + 3)
  assert.equal(item.trip.days[0][0].note, '看荷花')
  assert.equal(item.url, null)
  await assert.rejects(getRoute(guestOffset + 1))
  assert.equal((await getRoute(1)).number, 1)
})
test('Availability failures prevent replacing a working snapshot', async () => {
  const request = async (url) =>
    url.startsWith('https://api.github.com/') ? Response.json([]) : new Response(null, { status: 503 })
  await assert.rejects(collectRoutes({ inbox: config, request }), /503/)
})
