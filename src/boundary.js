import { decodePolyline } from './polyline.js'

// Shared with the Vite data splitter. A bucket contains a few unrelated cities,
// so always check the country, name and reference point before using a ring.
export function bucket({ code, name }) {
  let n = 0
  for (const c of code + name) n = (n * 31 + c.codePointAt(0)) & 1023
  return 'borders/' + n + '.json'
}

export function matchBoundary(city, rows) {
  const found = rows.find(
    ([code, name, lat, lon]) =>
      code === city.code &&
      name === city.name &&
      Math.abs(city.lat - lat) < 0.00001 &&
      Math.abs(city.lon - lon) < 0.00001,
  )
  if (!found) return
  const lines = found[5].map((s) => decodePolyline(s, 1e5, 10000))
  if (
    !lines.length ||
    lines.some((r) => !r || r.length < 4 || r[0][0] !== r.at(-1)[0] || r[0][1] !== r.at(-1)[1])
  )
    return
  return { relation: found[4], lines }
}

export async function loadBoundary(city) {
  try {
    const response = await fetch('./' + bucket(city), { signal: AbortSignal.timeout(6000) })
    if (response.ok) return matchBoundary(city, await response.json())
  } catch {
    // A missing outline must never block planning or substitute a guessed extent.
  }
}
