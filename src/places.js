// [name, lat, lon, kind, alternate name or address, original Qingdao id?]
// Approximate WGS84 coordinates sourced from Wikipedia geotags, curated
// landmarks and the original Qingdao map. Live lookups receive city coordinates
// and the search term, never the saved itinerary, dates or journal.
let catalog
const cities = new Map()
const labels = { spot: '城市地标', station: '交通站点', hotel: '住宿' }
const aliases = {
  pier: '栈桥回澜阁 Zhanqiao',
  olympic: '奥林匹克帆船中心 Olympic Sailing Center',
  station: '青岛火车站 Qingdao Railway Station',
  north_station: '青岛北站 Qingdao North',
  signal: '信号山公园 Signal Hill',
  wusi: '五月的风 May Fourth Square',
  church: '天主教堂 St Michael',
  beer: '啤酒厂 Tsingtao Beer Museum',
  CN北京故宫: '故宫博物院 紫禁城',
  JP东京东京羽田机场: '东京国际机场 羽田空港',
  FR巴黎埃菲尔铁塔: '巴黎铁塔 艾菲尔铁塔',
  CN青岛青岛胶东国际机场: '青岛机场 胶东机场',
}

function normalize(text) {
  return text
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[\p{M}\p{P}\s]/gu, '')
}

async function read(url, signal, timeout = 6000) {
  const controller = new AbortController()
  const abort = () => controller.abort()
  if (signal?.aborted) abort()
  signal?.addEventListener('abort', abort, { once: true })
  const timer = setTimeout(abort, timeout)
  try {
    const response = await fetch(url, { signal: controller.signal })
    if (!response.ok) return null
    return await response.json()
  } catch {
    return null
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', abort)
  }
}

function kindOf(name, value) {
  if (
    /^(hotel|guest_house|hostel|motel|apartment)$/.test(value) ||
    /酒店|旅馆|旅館|宾馆|賓館|旅店|客栈|民宿|旅舍|ホテル|\b(hotel|hostel|motel|inn)\b/i.test(name)
  )
    return 'hotel'
  if (
    /^(station|halt|bus_station|ferry_terminal|aerodrome|terminal|subway_entrance)$/.test(value) ||
    /[机機]场|機場|空港|车站|車站|码头|碼頭|[站駅]$|\b(station|airport|terminal)\b/i.test(name)
  )
    return 'station'
  return 'spot'
}

const landmark =
  /博物|美[术術]|[广廣][场場]|公[园園]|[剧劇]院|教堂|[纪紀]念|[动動植]物[园園]|遗址|遺址|美術館|名[胜勝]|[寺塔庙廟宫宮堂阁閣城陵湖桥橋山园園门門馆館街]$|\b(museum|church|cathedral|gallery|castle|palace|temple|shrine|park|tower|monument|memorial|gardens?|zoo|mosque|square|beach|fort|opera|market|basilica|abbey|bridge)\b/i

async function wikipedia(city, query, signal) {
  const lang = query
    ? /[\u3400-\u9fff]/u.test(query)
      ? 'zh'
      : 'en'
    : ['CN', 'JP', 'KR', 'MO', 'HK', 'TW'].includes(city.code)
      ? 'zh'
      : 'en'
  const params = new URLSearchParams({
    action: 'query',
    format: 'json',
    formatversion: 2,
    origin: '*',
    ...(query
      ? {
          generator: 'search',
          gsrsearch: 'intitle:"' + query.replaceAll('"', '') + '"',
          gsrlimit: 16,
          prop: 'coordinates',
          colimit: 20,
        }
      : {
          list: 'geosearch',
          gscoord: city.lat + '|' + city.lon,
          gsradius: 10000,
          gslimit: 450,
        }),
  })
  const data = await read('https://' + lang + '.wikipedia.org/w/api.php?' + params, signal)
  const pages = data?.query?.geosearch || data?.query?.pages?.sort((a, b) => a.index - b.index) || []
  const result = []
  for (const page of pages) {
    const { lat, lon } = page.coordinates?.[0] || page
    if (!withinCity(city, lat, lon)) continue
    const name = page.title.replace(/ \([^()]+\)$/, '')
    const kind = kindOf(name)
    if (!query && kind === 'spot' && !landmark.test(name)) continue
    result.push({ id: lang + page.pageid, name, lat, lon, kind, detail: labels[kind] })
  }
  return result
}

// Include outlying airports while excluding similarly named landmarks abroad.
function withinCity(city, lat, lon) {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    Math.hypot(city.lat - lat, (city.lon - lon) * Math.cos((city.lat * Math.PI) / 180)) < 0.8
  )
}

const tags = {
  spot: ['tourism:attraction', 'tourism:museum', 'tourism:zoo', 'historic:monument'],
  hotel: ['tourism:hotel', 'tourism:hostel', 'tourism:guest_house'],
  station: ['railway:station', 'aeroway:aerodrome', 'amenity:bus_station', 'amenity:ferry_terminal'],
}

async function photon(city, query, kind, signal) {
  const { lat, lon } = city
  const path = query ? 'api' : 'reverse'
  const params = new URLSearchParams({ lat, lon, limit: query ? 16 : 30 })
  // Photon only supports default (local), en, fr and de. Keep Chinese names
  // even if the browser's Accept-Language preference is English.
  if (['CN', 'HK', 'MO', 'TW'].includes(city.code)) params.set('lang', 'default')
  if (query) {
    const dx = 0.8 / Math.max(0.1, Math.cos((lat * Math.PI) / 180))
    params.set('q', query)
    params.set(
      'bbox',
      [
        Math.max(-180, lon - dx),
        Math.max(-90, lat - 0.8),
        Math.min(180, lon + dx),
        Math.min(90, lat + 0.8),
      ].join(','),
    )
  } else {
    params.set('radius', 12)
    for (const tag of tags[kind] || tags.spot) params.append('osm_tag', tag)
  }
  const data = await read('https://photon.komoot.io/' + path + '/?' + params, signal, 4500)
  const result = []
  for (const { geometry, properties: p } of data?.features || []) {
    const [lon, lat] = geometry.coordinates
    if (!p.name || !withinCity(city, lat, lon)) continue
    const kind = kindOf(p.name, p.osm_value)
    const detail = [...new Set([p.district || p.locality, p.street, p.housenumber])]
      .filter((s) => s && s !== p.name)
      .join(' ')
    result.push({
      id: 'osm' + p.osm_type + p.osm_id,
      name: p.name,
      lat,
      lon,
      kind,
      detail: detail || labels[kind],
    })
  }
  return result
}

function unique(places) {
  return places.filter(
    (p, i) =>
      places.findIndex(
        (q) =>
          p.id === q.id ||
          (q.name === p.name && Math.abs(q.lat - p.lat) + Math.abs(q.lon - p.lon) < 0.01),
      ) === i,
  )
}

async function load(city) {
  catalog ??= read('./places/catalog.json')
  const records = await catalog
  if (!records) catalog = null
  const key = city.code + city.name.replace(/市$/, '')
  const rows = records?.[key]
  if (rows) {
    return rows.map(([name, lat, lon, kind, detail, id]) => ({
      id: id || key + name,
      name,
      lat,
      lon,
      kind,
      detail: detail || labels[kind],
    }))
  }
  const found = await wikipedia(city, '')
  if (!found.some((p) => p.kind === 'spot')) found.push(...(await photon(city, '', 'spot')))
  return Object.keys(labels).flatMap((k) =>
    unique(found.filter((p) => p.kind === k)).slice(0, k === 'spot' ? 24 : 8),
  )
}

export async function getPlaces(city) {
  const key = [city.code, city.name, city.lat, city.lon].join('/')
  if (!cities.has(key)) cities.set(key, load(city))
  const result = await cities.get(key)
  if (!result.length) cities.delete(key)
  return result
}

export async function searchPlaces(city, query, kind = 'all', signal) {
  query = query.trim().slice(0, 120)
  const terms = normalize(query)
  const matchesKind = (p) => kind === 'all' || kind === p.kind
  const stored = await getPlaces(city)
  const local = stored.filter(
    (p) =>
      matchesKind(p) &&
      [p.name, p.detail, aliases[p.id]].some((text) => text && normalize(text).includes(terms)),
  )
  if (signal?.aborted) return []
  if (!query && (local.length || kind === 'all')) return local
  if (local.some((p) => normalize(p.name) === terms || normalize(p.detail) === terms)) return local
  const remote = await photon(city, query, kind, signal)
  if (!signal?.aborted && query && !remote.some(matchesKind)) {
    remote.push(...(await wikipedia(city, query, signal)))
  }
  if (signal?.aborted) return []
  return unique([...local, ...remote.filter(matchesKind)])
}
