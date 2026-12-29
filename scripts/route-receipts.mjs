import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { guestOffset, repo } from '../src/route-source.js'

export function issueDigest(issue) {
  const fields = [issue.number, issue.user?.login, issue.title, issue.body?.replaceAll('\r\n', '\n')]
  return createHash('sha256').update(JSON.stringify(fields)).digest('hex')
}

// Receipts are produced by the same build as the Pages artifact. Recheck the
// current Issue to avoid closing a different revision after a slow deployment.
export async function checkReceipts(receipts, { token, request = fetch, close = false }) {
  if (!token) throw Error('Missing GitHub token')
  const headers = { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json' }
  for (const { number, digest, route } of receipts) {
    if (![number, route].every((n) => Number.isSafeInteger(n) && n > 0 && n < guestOffset))
      throw Error('Invalid receipt')
    const url = 'https://api.github.com/repos/' + repo + '/issues/' + number
    const options = { headers, redirect: 'error', signal: AbortSignal.timeout(20000) }
    const current = await request(url, { ...options, redirect: 'manual' })
    if (close && [301, 302, 307, 308, 404, 410].includes(current.status)) continue
    if (!current.ok) throw Error('Cannot check Issue #' + number + ' (HTTP ' + current.status + ')')
    const issue = await current.json()
    if (
      issue.state !== 'open' ||
      issue.number !== number ||
      'pull_request' in issue ||
      issueDigest(issue) !== digest
    ) {
      if (!close) throw Error('Submission changed before archival: #' + number)
      continue
    }
    if (!close) continue
    const result = await request(url, {
      ...options,
      method: 'PATCH',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ state: 'closed', state_reason: 'completed' }),
    })
    if (!result.ok || (await result.json()).state !== 'closed')
      throw Error('Cannot close Issue #' + number + ' (HTTP ' + result.status + ')')
    console.log('Closed #' + number + ' after publishing route ' + route)
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [, , command, manifest] = process.argv
  if (process.env.GITHUB_REPOSITORY !== repo || !['verify', 'close'].includes(command))
    throw Error('Invalid repository or command')
  await checkReceipts(JSON.parse(await readFile(manifest, 'utf8')), {
    token: process.env.GITHUB_TOKEN,
    close: command === 'close',
  })
}
