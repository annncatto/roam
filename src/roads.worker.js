import { VectorTile } from '@mapbox/vector-tile'
import Pbf from 'pbf'
import { streetPath } from './roads.js'

let tiles = new Map()
self.onmessage = ({ data: { generation, tiles: visible, jobs } }) => {
  if (visible) {
    const next = new Map()
    for (const entry of visible) {
      if (typeof entry === 'number') {
        next.set(entry, tiles.get(entry))
      } else {
        const { id, bytes, x, y, z } = entry
        const tile = new VectorTile(new Pbf(new Uint8Array(bytes)))
        next.set(id, { tile, x, y, z })
      }
    }
    tiles = next
  }
  const view = [...tiles.values()]
  const results = jobs.map(({ key, a, b, mode }) => [key, streetPath(view, a, b, mode)])
  self.postMessage({ generation, results })
}
