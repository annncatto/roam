export const repo = 'annncatto/yaoye'
const issues = 'https://github.com/' + repo + '/issues'
const prefix = '【Yaoye 路线】'
const maxBody = 60000
const maxJSON = 1024 * 1024
const tooLarge = '路线太长，无法发布到 GitHub，请导出旅行备份'
const unavailable = '公开路线已关闭、不存在或数据损坏'

// Bound output as it streams, before materializing either the bytes or the JSON.
async function bytes(stream, limit) {
  const reader = stream.getReader()
  const chunks = []
  let total = 0
  while (true) {
    const { value, done } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > limit) {
      await reader.cancel()
      throw new Error(tooLarge)
    }
    chunks.push(value)
  }
  return new Uint8Array(await new Blob(chunks).arrayBuffer())
}

// Keep user-entered names from creating Markdown, mentions or issue references.
// The data block still carries the original text, including all notes and tracks.
function name(value, length = 24) {
  const clean = String(value ?? '')
    .slice(0, 160)
    .normalize('NFKC')
    .replace(/[^\p{L}\p{M}\p{N}·]+/gu, ' ')
    .trim()
  return [...clean].slice(0, length).join('')
}

function summary(trip, city) {
  const days = trip.days
  const stops = days.reduce((n, day) => n + day.length, 0)
  const tracks = trip.tracks || []
  const marks = tracks.reduce((n, track) => n + (track.marks?.length || 0), 0)
  const dates = [trip.start, trip.end].filter((d) => /^\d{4}-\d\d-\d\d$/.test(d))
  const parts = [city, dates.join(' 至 '), days.length + ' 天', stops + ' 站']
  if (tracks.some((t) => t.segments?.length)) parts.push('含自驾轨迹')
  if (marks) parts.push(marks + ' 个标记')
  const rows = []
  for (const [i, day] of days.entries()) {
    if (!day.length) continue
    if (rows.length === 6) {
      rows.push('…')
      break
    }
    const route = day
      .slice(0, 6)
      .map((p) => name(p.name))
      .filter(Boolean)
      .join(' → ')
    rows.push('第 ' + (i + 1) + ' 天　' + route + (day.length > 6 ? ' → …' : ''))
  }
  return [parts.filter(Boolean).join(' · '), ...rows].join('\n\n')
}

// GPS samples use integer milliseconds and six-decimal coordinates. Store small
// integer offsets within each continuous segment. Leave higher precision imports
// untouched so a round trip never changes them.
function compact(trip) {
  // A route may have been rearranged since the user picked its street path.
  // Never include the coordinates of an old origin in a published trip.
  trip = {
    ...trip,
    days: trip.days.map((day) =>
      day.map((stop, i) => {
        if (!stop.roadPath || (stop.road && stop.from === day[i - 1]?.id)) return stop
        const { roadPath, ...current } = stop
        return current
      }),
    ),
  }

  if (!trip.tracks?.length) return trip
  const tracks = trip.tracks.map((track) => {
    const paths = []
    for (const segment of track.segments) {
      let x = 0,
        y = 0,
        time = track.started
      const points = []
      for (const [lat, lon, at] of segment) {
        const a = Math.round(lat * 1e6),
          b = Math.round(lon * 1e6)
        if (
          a / 1e6 !== lat ||
          b / 1e6 !== lon ||
          !Number.isSafeInteger(at) ||
          !Number.isSafeInteger(time)
        )
          return track
        points.push(a - x, b - y, at - time)
        x = a
        y = b
        time = at
      }
      paths.push(points)
    }
    const { segments, ...rest } = track
    return { ...rest, offsets: paths }
  })
  return { ...trip, tracks }
}
function expand(trip) {
  if (!trip?.tracks) return
  for (const track of trip.tracks) {
    if (!track.offsets) continue
    if (!Array.isArray(track.offsets) || !Number.isSafeInteger(track.started)) throw Error()
    track.segments = track.offsets.map((points) => {
      if (!Array.isArray(points) || points.length % 3 !== 0 || !points.every(Number.isSafeInteger))
        throw Error()
      let lat = 0,
        lon = 0,
        at = track.started
      const line = []
      for (let i = 0; i < points.length; i += 3) {
        lat += points[i]
        lon += points[i + 1]
        at += points[i + 2]
        if (Math.abs(lat) > 90e6 || Math.abs(lon) > 180e6 || !Number.isSafeInteger(at)) throw Error()
        line.push([lat / 1e6, lon / 1e6, at])
      }
      return line
    })
    delete track.offsets
  }
}

export async function publication(trip) {
  if (typeof CompressionStream === 'undefined') throw new Error('浏览器不支持压缩，请导出旅行备份')
  const json = new Blob([JSON.stringify(compact(trip))])
  if (json.size > maxJSON) throw new Error(tooLarge)
  const compressed = await bytes(
    json.stream().pipeThrough(new CompressionStream('gzip')),
    (maxBody * 3) / 4,
  )
  const payload = btoa(String.fromCharCode(...compressed))
  const city = name(trip.city.name, 36) || '旅行'
  const title = prefix + city + ' · ' + trip.days.length + ' 天'
  const body = summary(trip, city) + '\n\n<!-- yaoye-route:v1:' + payload + ' -->'
  if (body.length > maxBody) throw new Error(tooLarge)
  const url = new URL(issues + '/new')
  url.searchParams.set('title', title)
  url.searchParams.set('body', body)
  if (url.href.length <= 2000) return { url: url.href, body, title }
  url.searchParams.delete('body')
  return { url: url.href, body, title, copy: true }
}

export async function decode(issue) {
  if (
    !issue ||
    typeof issue !== 'object' ||
    'pull_request' in issue ||
    issue.state === 'closed' ||
    !Number.isSafeInteger(issue.number) ||
    issue.number < 1 ||
    typeof issue.title !== 'string' ||
    !issue.title.startsWith(prefix) ||
    typeof issue.body !== 'string' ||
    issue.body.length > 65536
  )
    return null
  const body = issue.body.replaceAll('\r\n', '\n')
  if (body.length > maxBody) return null
  const payload = /^<!-- yaoye-route:v1:([A-Za-z0-9+/]+={0,2}) -->$/m.exec(body)?.[1]
  if (!payload) return null
  try {
    const data = Uint8Array.from(atob(payload), (c) => c.charCodeAt(0))
    const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip'))
    const trip = JSON.parse(
      new TextDecoder('utf-8', { fatal: true }).decode(await bytes(stream, maxJSON)),
    )
    if (!trip?.city || !Array.isArray(trip.days) || !trip.days.length) return null
    expand(trip)
    const login = issue.user?.login
    const author = typeof login === 'string' && /^[\w-]+(?:\[bot\])?$/.test(login) ? login : 'GitHub'
    const number = issue.number
    return { trip, author, number, url: issues + '/' + number }
  } catch {
    // Invalid base64, gzip, UTF-8 or JSON only invalidates its own issue.
    return null
  }
}

// Pages serves the index alongside the app. No credentials or API quota
// are needed on a visitor's device. Revalidate after each publication.
async function index(signal) {
  if (typeof DecompressionStream === 'undefined') throw new Error('请更新浏览器后查看公开路线')
  const response = await fetch('./routes/index.json', { credentials: 'omit', cache: 'no-cache', signal })
  if (!response.ok) throw new Error('暂时无法读取公开路线')
  const data = await response.json()
  if (!Array.isArray(data?.items)) throw new Error('无法读取路线列表')
  return data.items
}
const readItem = (row) => decode({ ...row, user: { login: row?.author } })
export async function listRoutes(signal) {
  const items = []
  for (const row of await index(signal)) {
    signal?.throwIfAborted()
    const item = await readItem(row)
    if (item) items.push(item)
  }
  return items
}
export async function getRoute(number, signal) {
  if (typeof number === 'string' && /^\d+$/.test(number)) number = Number(number)
  if (!Number.isSafeInteger(number) || number < 1) throw new Error(unavailable)
  const data = await index(signal)
  const item = await readItem(data.find((row) => row?.number === number))
  if (!item) throw new Error(unavailable)
  return item
}
