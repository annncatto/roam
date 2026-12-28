import { readFileSync, writeFileSync } from 'node:fs'
const read = (name) => JSON.parse(readFileSync(name))
const iso = read('/usr/share/iso-codes/json/iso_3166-1.json')['3166-1']
const world = read('node_modules/world-atlas/countries-110m.json')
const codes = Object.fromEntries(iso.map((c) => [c.numeric, c.alpha_2]))
for (const g of world.objects.countries.geometries) {
  g.properties = {
    code: codes[g.id] || { Kosovo: 'XK', 'N. Cyprus': 'CY', Somaliland: 'SO' }[g.properties.name],
  }
}
writeFileSync('src/earth.json', JSON.stringify(world))
