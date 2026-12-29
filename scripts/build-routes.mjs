import { randomUUID } from 'node:crypto'
import { appendFile, mkdir, rename, unlink, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { routePreview } from './route-preview.mjs'
import { inboxConfig } from '../src/inbox.js'
import { loadArchive, reviewRoutes } from './route-archive.mjs'
import { currentTrip, publication, guestName, guestOffset, repo } from '../src/public-routes.js'
import { importTrip } from '../src/trip-import.js'

const endpoint = 'https://api.github.com/repos/' + repo + '/issues'
const target = fileURLToPath(new URL('../dist/routes/index.json', import.meta.url))

// Use only the same public role as a visitor. Never issue an admin query and
// never turn a temporarily unavailable inbox into an empty published snapshot.
async function* approvedRoutes(config, request) {
  let after = 0
  for (;;) {
    const url = new URL('yaoye_submissions', config.url)
    url.search = 'select=id,trip,status&status=eq.approved&order=id.asc&limit=100&id=gt.' + after
    const response = await request(url.href, {
      headers: { apikey: config.key },
      redirect: 'error',
      signal: AbortSignal.timeout(20000),
    })
    if (!response.ok) throw Error('Inbox request failed (HTTP ' + response.status + ')')
    const rows = await response.json()
    if (!Array.isArray(rows)) throw Error('Invalid response from inbox')
    if (!rows.length) return
    for (const { id, status, trip: raw } of rows) {
      const number = guestOffset + id
      if (!Number.isSafeInteger(number) || id <= after || number > 9999999999999)
        throw Error('Invalid inbox sequence')
      after = id
      if (status !== 'approved') continue
      const parsed = importTrip(raw, true)
      if (!parsed?.days.some((day) => day.length)) throw Error('Check approved submission ' + id)
      const trip = currentTrip({ ...parsed, id: 'guest', day: 0 })
      yield { number, author: guestName, trip }
    }
  }
}

async function* openIssues(request, token, inbox) {
  const headers = {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
  }
  if (token) headers.Authorization = 'Bearer ' + token
  // Read oldest first so new Issues don't shift the earlier pages. Never
  // forward credentials to a URL from a Link header or a redirect.
  for (let page = 1; ; page++) {
    const url = endpoint + '?state=open&sort=created&direction=asc&per_page=100&page=' + page
    const response = await request(url, {
      headers,
      redirect: 'error',
      signal: AbortSignal.timeout(30000),
    })
    if (response.status !== 200)
      throw Error('GitHub Issues request failed (HTTP ' + response.status + ')')
    const rows = await response.json()
    if (!Array.isArray(rows)) throw Error('Invalid response from GitHub Issues')
    for (const issue of rows) {
      if (inbox && issue?.user?.login !== repo.split('/')[0]) continue
      yield issue
    }
    if (!/\brel="next"/i.test(response.headers.get('link') || '')) break
    if (!rows.length) throw Error('Incomplete GitHub Issues page')
  }
}

export async function collectRoutes({ request = fetch, token, inbox, archiveDir, review = true } = {}) {
  const archived = await loadArchive(archiveDir)
  const {
    routes: records,
    additions,
    receipts,
  } = await reviewRoutes(archived, review ? openIssues(request, token, inbox) : [])
  const routes = new Map()
  const previews = new Map()
  for (const record of records) {
    const {
      number,
      author,
      trips: [trip],
    } = record
    const { title, body } = await publication(trip)
    previews.set(number, routePreview(record, trip))
    routes.set(number, { number, author, title, body })
  }
  if (inbox) {
    for await (const item of approvedRoutes(inbox, request)) {
      previews.set(item.number, routePreview(item, item.trip))
      routes.set(item.number, item)
    }
  }
  const items = [...routes.values()].sort((a, b) => b.number - a.number)
  return { items, previews: items.map((item) => previews.get(item.number)), additions, receipts }
}

const pending = new Map()
export async function buildRoutes({ output = target, stage, githubOutput, ...options } = {}) {
  const file = resolve(output)
  // Match the workflow's ordering when callers share a destination.
  const previous = pending.get(file)
  const task = (async () => {
    if (previous) await previous.catch(() => {})
    const { items, previews, additions, receipts } = await collectRoutes(options)
    if (stage && receipts.length) {
      await mkdir(stage, { recursive: true })
      for (const row of additions) {
        await writeFile(resolve(stage, row.number + '.json'), JSON.stringify(row, null, 2) + '\n', {
          flag: 'wx',
        })
      }
      await writeFile(resolve(stage, 'receipts.json'), JSON.stringify(receipts), { flag: 'wx' })
      if (githubOutput)
        await appendFile(githubOutput, 'reviewed=true\nchanged=' + (additions.length > 0) + '\n')
    }
    await mkdir(dirname(file), { recursive: true })
    await writeIndex(file, items)
    await writeIndex(resolve(dirname(file), 'home.json'), previews)
    return items.length
  })()
  pending.set(file, task)
  try {
    return await task
  } finally {
    if (pending.get(file) === task) pending.delete(file)
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const count = await buildRoutes({
    token: process.env.GITHUB_TOKEN,
    inbox: inboxConfig(process.env),
    archiveDir: fileURLToPath(new URL('../data/routes/', import.meta.url)),
    review: Boolean(process.env.ROUTE_STAGE),
    stage: process.env.ROUTE_STAGE,
    githubOutput: process.env.GITHUB_OUTPUT,
  })
  console.log('Indexed ' + count + ' public routes.')
}

async function writeIndex(file, items) {
  const staging = file + '.' + randomUUID() + '.tmp'
  try {
    await writeFile(staging, JSON.stringify({ items }) + '\n', { flag: 'wx' })
    await rename(staging, file)
  } finally {
    await unlink(staging).catch((error) => {
      if (error.code !== 'ENOENT') throw error
    })
  }
}
