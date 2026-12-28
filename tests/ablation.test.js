import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cutEdge } from '../scripts/ablation.mjs'

test('The thermal mask is repeatable, covers the title edge and leaves the sun in view', () => {
  const edge = cutEdge()
  assert.equal(cutEdge(), edge)
  assert.match(edge, /^M-260 0H\d+(L\d+ \d+)+H-260Z$/)
  const points = Array.from(edge.matchAll(/L(\d+) (\d+)/g), ([, x, y]) => [+x, +y])
  assert.ok(points.every(([x, y], i) => x >= 15 && x < 122 && y > (points[i - 1]?.[1] || 0)))
  assert.equal(points.at(-1)[1], 100)
  assert.ok(Math.min(...points.map((p) => p[0])) < 50)
})
