// WGS84. Localised, ranked and supplemented with manually selected city centres.
// Natural Earth 1:10m populated places (public domain) and GeoNames cities15000
// https://download.geonames.org/export/dump/ (https://creativecommons.org/licenses/by/4.0/).
// world.json holds a country dictionary and ranked [code, name, en, lat, lon, zoom, pinyin?] rows.
let pending, countries, index
const aliases = {
  CN青岛: ['青島', '青岛市', 'Tsingtao', 'Tsingtau', 'qd'],
  CN北京: ['Peking', 'bj'],
  CN上海: ['sh'],
  CN广州: ['Canton', 'gz'],
  CN厦门: ['Amoy', '廈門'],
  CN重庆: ['重慶', 'cq'],
  CN延吉: ['延边'],
  CN黄山: ['屯溪'],
  CN马尔康: ['阿坝州'],
  CN苏州: ['蘇州'],
  CN成都: ['Chengtu'],
  HK香港: ['Hongkong'],
  MO澳门: ['澳門', 'Macao'],
  TW台北: ['臺北'],
  JP东京: ['東京', '東京都', 'Tokyo-to'],
  JP大阪: ['大阪府'],
  JP京都: ['京都府'],
  JP横滨: ['横浜'],
  JP福冈: ['福岡'],
  JP神户: ['神戸'],
  JP石垣: ['石垣岛'],
  JP松江: ['岛根'],
  JP盛冈: ['岩手'],
  JP镰仓: ['鎌倉'],
  JP札幌: ['北海道', 'Hokkaido'],
  JP那霸: ['那覇'],
  JP富士河口湖: ['河口湖', '富士山', 'Kawaguchiko', 'Fuji'],
  KR首尔: ['首爾', '汉城', '서울'],
  KR济州: ['济州岛'],
  ID巴厘岛: ['巴厘'],
  TH芭堤雅: ['芭提雅'],
  MY槟城: ['George Town', '乔治市'],
  US纽约: ['NYC', 'New York City', '紐約'],
  US洛杉矶: ['LA', '洛杉磯'],
  US旧金山: ['San Fran', '三藩市', 'SF'],
  US华盛顿: ['Washington DC'],
  US檀香山: ['夏威夷', 'Hawaii'],
  US西雅图: ['西雅圖'],
  AU悉尼: ['雪梨'],
  DE慕尼黑: ['München'],
  IT罗马: ['Roma'],
  KZ阿斯塔纳: ['努尔苏丹', 'Nur-Sultan'],
  CH卢塞恩: ['琉森'],
  VN胡志明市: ['西贡', 'Saigon'],
  US圣何塞: ['硅谷'],
  IS雷克雅未克: ['雷克雅维克'],
}
const countryAliases = {
  GB: ['UK', 'Britain', 'England', '英格兰', '英國'],
  US: ['USA', 'America', '美國'],
  CN: ['中國', 'PRC'],
  KR: ['Korea', '韓國'],
  JP: ['Nippon'],
  DE: ['Deutschland', '德國'],
  FR: ['法國'],
  IT: ['Italia', '義大利'],
  CH: ['Schweiz', 'Suisse'],
  ES: ['España'],
  VN: ['Viet Nam'],
  NL: ['Holland'],
}
const normalize = (value) =>
  value
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[\p{M}\p{P}\s]/gu, '')

async function readIndex() {
  const response = await fetch('./cities/world.json')
  if (!response.ok) throw new Error('城市数据加载失败')
  const [regions, rows] = await response.json()
  countries = Object.fromEntries(
    Object.entries(regions).map(([code, names]) => [
      code,
      [code, ...names, ...(countryAliases[code] || [])].map(normalize),
    ]),
  )
  index = rows.map(([code, name, en, lat, lon, zoom, py]) => ({
    city: { name, en, lat, lon, zoom, code, country: regions[code][0] },
    names: [name, en, py, ...(aliases[code + name] || [])].filter(Boolean).map(normalize),
  }))
  return index.map((row) => row.city)
}

export function loadCities() {
  pending ??= readIndex().catch((error) => {
    pending = null
    throw error
  })
  return pending
}

function localResults(key) {
  // Prefer exact matches. Preserve the catalogue's popularity order within each tier.
  const tiers = [[], [], [], [], [], []]
  const regions = new Map()
  const qualified = new Map()
  for (const [code, names] of Object.entries(countries)) {
    for (const n of names.slice(1)) {
      if (key.length <= n.length) continue
      if (key.startsWith(n)) qualified.set(code, key.slice(n.length))
      else if (key.endsWith(n)) qualified.set(code, key.slice(0, -n.length))
    }
    if (names.includes(key)) regions.set(code, 1)
    else if (names.slice(1).some((n) => n.startsWith(key))) regions.set(code, 4)
  }
  for (const { city, names } of index) {
    const country = regions.get(city.code)
    const part = qualified.get(city.code)
    if (names[0] === key || names[1] === key || (part && names.includes(part))) tiers[0].push(city)
    else if (names.includes(key)) tiers[1].push(city)
    else if (country === 1) tiers[2].push(city)
    else if (names.some((n) => n.startsWith(key) || (part && n.startsWith(part)))) tiers[3].push(city)
    else if (country) tiers[4].push(city)
    else if (names.slice(0, 3).some((n) => n.includes(key))) tiers[5].push(city)
  }
  return tiers.flat().slice(0, 12)
}

async function lookupRemote(query, signal) {
  const controller = new AbortController()
  const cancel = () => controller.abort()
  const timer = setTimeout(cancel, 4000)
  signal?.addEventListener('abort', cancel, { once: true })
  try {
    const params = new URLSearchParams({
      name: query,
      count: 30,
      language: /[a-z]/i.test(query) ? 'en' : 'zh',
    })
    const response = await fetch('https://geocoding-api.open-meteo.com/v1/search?' + params, {
      signal: controller.signal,
    })
    if (!response.ok) return []
    const { results = [] } = await response.json()
    return results
      .filter(
        (row) =>
          /^PPL(?:A\d?|C)?$/.test(row.feature_code) &&
          row.country_code &&
          row.country &&
          row.name &&
          Number.isFinite(row.latitude) &&
          Number.isFinite(row.longitude),
      )
      .sort((a, b) => (b.population || 0) - (a.population || 0))
      .slice(0, 12)
      .map((row) => ({
        name: row.name,
        en: /[a-z]/i.test(row.name) ? row.name : '',
        country: countries[row.country_code]?.[1] || row.country,
        code: row.country_code,
        lat: row.latitude,
        lon: row.longitude,
        zoom: row.population > 500000 ? 12 : 13,
      }))
  } catch {
    return []
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', cancel)
  }
}

export async function searchCities(query, signal) {
  const key = normalize(query.trim()).replace(/(.)市$/u, '$1')
  if (!key || signal?.aborted) return []
  await loadCities()
  if (signal?.aborted) return []
  const cities = localResults(key)
  return cities.length || key.length < 2 ? cities : lookupRemote(query.trim(), signal)
}
