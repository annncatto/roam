import { geoDistance } from 'd3-geo'
import { mesh, feature } from 'topojson-client'
import world from './earth.json'

export const borders = mesh(world, world.objects.countries, (a, b) => a !== b)
export const land = feature(world, world.objects.land)
export const countries = feature(world, world.objects.countries).features

export const favorites =
  '东京 巴黎 北京 开罗 新德里 悉尼 新加坡 莫斯科 纽约 伦敦 里约热内卢 洛杉矶 开普敦 迪拜 伊斯坦布尔 内罗毕 墨西哥城 布宜诺斯艾利斯 温哥华 曼谷 马德里 雷克雅未克 利马 奥克兰 罗马 旧金山 檀香山'.split(
    ' ',
  )

export function rankCities(cities) {
  return [
    ...new Set([
      ...favorites.map((n) => cities.find((c) => c.name === n)).filter(Boolean),
      ...cities.slice(0, 550),
    ]),
  ]
}

// Use the same local ranking whether the point comes from a ray hit or a flat map.
export function candidates(cities, code, point, zoom) {
  let group = cities.filter((city) => city.code === code)
  const dist = (city) => geoDistance([city.lon, city.lat], point)
  if (!group.length)
    group = cities
      .filter((city) => dist(city) < 0.08)
      .sort((a, b) => dist(a) - dist(b))
      .slice(0, 1)
  if (group.length <= 1) return group
  // At high zoom the clicked neighbourhood matters more than prominence.
  const score = (city, i) => 1.05 / (1 + i * 0.19) + 1.48 * Math.exp(-dist(city) * zoom * 13)
  const nearby = group
    .map((city, i) => ({ city, score: score(city, i) }))
    .sort((a, b) => b.score - a.score)
  return [...new Set([...nearby.slice(0, zoom > 2.5 ? 4 : 2).map((r) => r.city), ...group])].slice(0, 5)
}
