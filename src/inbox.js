// Both Pages and the snapshot builder use the same public, anonymous role.
export function inboxConfig(env) {
  const url = env.VITE_SUPABASE_URL?.replace(/\/$/, '')
  const key = env.VITE_SUPABASE_PUBLISHABLE_KEY
  if (!url && !key) return null
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(url) || !/^sb_publishable_[\w-]+$/.test(key))
    throw Error('Check the Supabase project URL and publishable key')
  return { url: url + '/rest/v1/', key }
}

export async function submitRoute(config, trip, request = fetch) {
  const json = JSON.stringify(trip)
  if (new Blob([json]).size > 65536) throw Error('行程太长，请精简后再投稿')
  const response = await request(config.url + 'rpc/submit_yaoye_route', {
    method: 'POST',
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    redirect: 'error',
    headers: { 'Content-Type': 'application/json', apikey: config.key },
    body: JSON.stringify({ route: trip }),
    signal: AbortSignal.timeout(15000),
  })
  if (response.status === 429) throw Error('投稿较多，请稍后再试')
  if (!response.ok || (await response.json()) !== true) throw Error('未能确认收件，请稍后重试')
}
