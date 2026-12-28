import L from 'leaflet'

// City boundaries stay below all route, rail, label and marker layers.
export function cityExtent(map, camera, center) {
  let bounds,
    active = false,
    untouched = true
  const area = map.getContainer()
  const button = document.querySelector('#planner .city-name')
  function leave() {
    untouched = false
    active = false
    area.classList.remove('city-extent')
    if (bounds) button.title = '查看市界'
  }
  const events = new AbortController()
  for (const type of ['pointerdown', 'wheel', 'keydown'])
    area.addEventListener(type, leave, { passive: true, signal: events.signal })
  map.once('unload', () => events.abort())

  function fit(animate = true) {
    const { x: w, y: h } = map.getSize()
    const card = document.querySelector('#planner #card')
    const narrow = w <= 700
    const left = card.hidden || narrow ? 22 : card.offsetLeft + card.offsetWidth + 32
    const top = narrow ? 76 : 106
    const bottom = card.hidden ? 74 : narrow ? Math.min(h - top - 80, h - card.offsetTop + 13) : 52
    const a = L.point(left, top),
      b = L.point(narrow ? 68 : 100, bottom)
    if (w - a.x - b.x < 92 || h - a.y - b.y < 74) return center()
    const z = Math.min(15, map.getBoundsZoom(bounds, false, a.add(b)))
    const middle = map
      .project(bounds.getSouthWest(), z)
      .add(map.project(bounds.getNorthEast(), z))
      .add(b.subtract(a))
      .divideBy(2)
    active = true
    area.classList.add('city-extent')
    button.title = '回到主城区'
    camera.go(map.unproject(middle, z), z, animate)
  }
  map.on('resize', () => {
    if (active) fit(false)
  })
  function leaveOverview() {
    if (!active) return
    leave()
    center()
  }
  return {
    outline({ lines, relation }, first) {
      const pane = map.createPane('cityBoundary')
      pane.style.zIndex = '350'
      pane.style.pointerEvents = 'none'
      const line = L.polyline(lines, {
        renderer: L.svg({ pane: 'cityBoundary', padding: 0.15 }),
        interactive: false,
        className: 'city-boundary',
        color: '#444c60',
        opacity: 0.86,
        weight: 1.2,
        smoothFactor: 0.7,
      }).addTo(map)
      line.getElement().dataset.relation = relation
      // Keep remote islands in the layer without fitting hundreds of kilometres
      // of empty ocean. The first ring contains the selected city centre.
      const core = L.latLngBounds(lines[0])
      const nearby = core.pad(0.6)
      bounds = L.latLngBounds(core.getSouthWest(), core.getNorthEast())
      for (const ring of lines.slice(1)) {
        const part = L.latLngBounds(ring)
        if (nearby.intersects(part)) bounds.extend(part)
      }
      button.title = '查看市界'
      if (first && untouched) fit(false)
    },
    overview() {
      if (!bounds) return center()
      if (active) leaveOverview()
      else fit()
    },
    leaveOverview,
    zoom(delta) {
      leave()
      camera.zoomBy(delta)
    },
  }
}
