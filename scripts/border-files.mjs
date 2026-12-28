import { join } from 'node:path'
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { bucket } from '../src/boundary.js'

// Keep the catalogue out of the JS bundles, including the planner.
export function borderFiles() {
  const files = Array.from({ length: 1024 }, () => [])
  const source = readFileSync(new URL('../data/boundaries.jsonl', import.meta.url), 'utf8')
  const routes = new Map(files.map((items, i) => ['borders/' + i + '.json', items]))
  for (const line of source.trim().split('\n')) {
    const [code, name] = JSON.parse(line)
    routes.get(bucket({ code, name })).push(line)
  }
  const content = (lines) => '[' + lines.join(',') + ']'
  return {
    name: 'city-boundaries',
    writeBundle({ dir }) {
      mkdirSync(join(dir, 'borders'), { recursive: true })
      for (const [fileName, lines] of routes) writeFileSync(join(dir, fileName), content(lines))
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const name = req.url?.match(/(?:^|\/)(borders\/\d+\.json)(?:\?.*)?$/)?.[1]
        if (!routes.has(name)) return next()
        res.setHeader('Content-Type', 'application/json')
        res.end(content(routes.get(name)))
      })
    },
  }
}
