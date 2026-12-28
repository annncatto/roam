import { borderFiles } from './scripts/border-files.mjs'
import { readFileSync } from 'node:fs'
import { cutEdge } from './scripts/ablation.mjs'
import { defineConfig } from 'vite'

// Embed only the cities used before the user searches, clicks a country or zooms in.
const [regions, rows] = JSON.parse(readFileSync(new URL('./public/cities/world.json', import.meta.url)))
const featured = rows.slice(0, 180).map(([code, name, en, lat, lon, zoom]) => ({
  code,
  name,
  en,
  lat,
  lon,
  zoom,
  country: regions[code][0],
}))
export default defineConfig({
  plugins: [borderFiles()],
  define: { __PAPER_EDGE__: JSON.stringify(cutEdge()), __FEATURED_CITIES__: JSON.stringify(featured) },
})
