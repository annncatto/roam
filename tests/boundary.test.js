import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { bucket, matchBoundary } from '../src/boundary.js'

const rows = readFileSync(new URL('../data/boundaries.jsonl', import.meta.url), 'utf8')
  .trim()
  .split('\n')
  .map((line) => JSON.parse(line))
const key = ([code, name, lat, lon]) => ({ code, name, lat, lon })

test('City borders are closed, continuous rings with valid coordinates', () => {
  for (const row of rows) {
    const city = key(row)
    const outline = matchBoundary(city, [row])
    assert.ok(outline?.lines.length, city.name)
    assert.ok(Number.isInteger(outline.relation))
    assert.match(bucket(city), /^borders\/\d+\.json$/)
    for (const path of outline.lines) {
      assert.deepEqual(path[0], path.at(-1))
      assert.ok(path.every(([, lon], i) => !i || Math.abs(lon - path[i - 1][1]) < 180))
    }
  }
})

test('A local district, region or homonym cannot stand in for the chosen city', () => {
  for (const [name, osm] of [
    ['青岛', 3469133],
    ['东京', 1543125],
    ['纽约', 175905],
    ['巴黎', 7444],
  ]) {
    const city = key(rows.find((r) => r[1] === name))
    assert.equal(matchBoundary(city, rows).relation, osm)
    assert.equal(matchBoundary({ ...city, lon: city.lon + 1 }, rows), undefined)
    assert.equal(matchBoundary({ ...city, code: 'XX' }, rows), undefined)
  }
  const row = rows[0]
  assert.equal(matchBoundary(key(row), [[...row.slice(0, 5), ['?']]]), undefined)
})
