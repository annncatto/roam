import { createHash } from 'node:crypto'
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { currentTrip, decode, guestOffset, publication } from '../src/public-routes.js'
import { importTrip } from '../src/trip-import.js'
import { issueDigest } from './route-receipts.mjs'

const authorName = /^[\w-]+(?:\[bot\])?$/
const numberOK = (n) => Number.isSafeInteger(n) && n > 0 && n < guestOffset

// Archive the fields understood by the planner. Never copy Issue markdown,
// links, comments or local browser identifiers into a long-lived route.
function record(number, author, raw) {
  if (!numberOK(number) || typeof author !== 'string' || !authorName.test(author)) return
  const clean = importTrip(raw, true)
  if (!clean || !clean.days.some((day) => day.length)) return
  const trip = currentTrip({ ...clean, id: 'yaoye-' + number, day: 0 })
  return { roam: 1, number, author, trips: [trip] }
}

export async function loadArchive(dir) {
  if (!dir) return []
  const files = await readdir(dir).catch((err) => {
    if (err.code === 'ENOENT') return []
    throw err
  })
  const result = []
  for (const file of files.sort()) {
    if (!file.endsWith('.json')) continue
    const data = JSON.parse(await readFile(join(dir, file), 'utf8'))
    const row = record(data?.number, data?.author, data?.trips?.[0])
    if (!row || data.roam !== 1 || data.trips.length !== 1 || file !== row.number + '.json')
      throw Error('Invalid archived route: ' + file)
    result.push(row)
  }
  return result
}

// A copy may have a fresh trip ID, new point IDs and a different selected day.
// Keep dates, stop order, notes, mode choices, overnight stays and actual paths.
function fingerprint(row) {
  const json = JSON.stringify(row.trips[0], (key, value) =>
    key === 'id' || key === 'from' ? undefined : value,
  )
  return createHash('sha256').update(json).digest('hex')
}

export async function reviewRoutes(archived, issues) {
  const routes = new Map(archived.map((row) => [row.number, row]))
  const known = new Map(archived.map((row) => [fingerprint(row), row.number]))
  const additions = []
  const receipts = new Map()
  for await (const issue of issues) {
    if (issue?.state !== 'open' || !numberOK(issue.number) || 'pull_request' in issue) continue
    const decoded = await decode(issue)
    const row = decoded && record(issue.number, issue.user?.login, decoded.trip)
    if (!row) continue
    // Only accept the site's unmodified submission form. A stray route block
    // pasted into a bug report must never turn it into a closable submission.
    const body = issue.body.replaceAll('\r\n', '\n').trim()
    const marker = body.indexOf('<!-- yaoye-route:v1:')
    let draft
    try {
      draft = await publication(row.trips[0])
    } catch {
      continue
    }
    if (
      issue.title !== draft.title ||
      marker < 0 ||
      !/^<!-- yaoye-route:v1:[A-Za-z0-9+/]+={0,2} -->$/.test(body.slice(marker)) ||
      body.slice(0, marker).trimEnd() !== draft.body.split('<!--')[0].trimEnd()
    )
      continue
    const key = fingerprint(row)
    const existing = routes.get(row.number)
    if (existing && (existing.author !== row.author || fingerprint(existing) !== key)) continue
    if (!known.has(key)) {
      additions.push(row)
      routes.set(row.number, row)
      known.set(key, row.number)
    }
    receipts.set(row.number, { number: row.number, route: known.get(key), digest: issueDigest(issue) })
  }
  return { routes: [...routes.values()], additions, receipts: [...receipts.values()] }
}
