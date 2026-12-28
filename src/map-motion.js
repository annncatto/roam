// Leaflet 1.9's flyTo frames keep marker positions, vector layers and the
// tile grid in one projection. Use the same update path with a shorter,
// critically damped move in Mercator space, without the extra zoom-out.
const reduced = matchMedia('(prefers-reduced-motion: reduce)')
export function mapCamera(map) {
  const node = map.getContainer()
  let frame = 0,
    destination
  const interrupt = () => {
    if (!frame) return
    cancelAnimationFrame(frame)
    frame = 0
    destination = null
    node.classList.remove('gliding')
    // Finalise the grid even on a same-zoom pan or an interrupted glide.
    map.fire('zoom')
    map._moveEnd(true)
  }
  const events = ['pointerdown', 'wheel', 'keydown']
  for (const type of events) node.addEventListener(type, interrupt, { capture: true, passive: true })
  map.once('unload', () => {
    cancelAnimationFrame(frame)
    for (const type of events) node.removeEventListener(type, interrupt, true)
  })
  function go(to, zoom, animate = true) {
    if (!animate || reduced.matches || !map._move) {
      interrupt()
      map.setView(to, zoom, { animate: false })
      return
    }
    if (!frame) map.stop()
    else cancelAnimationFrame(frame)
    const z = map.getZoom(),
      dz = zoom - z
    const start = map.project(map.getCenter(), z)
    const delta = map.project(to, z).subtract(start)
    if (Math.abs(dz) < 0.001 && delta.distanceTo([0, 0]) < 1) {
      interrupt()
      return
    }
    if (!frame) map._moveStart(true)
    destination = { to, zoom }
    node.classList.add('gliding')
    const begin = performance.now()
    const duration = Math.min(520, 350 + Math.abs(dz) * 34)
    let gridZoom = z
    function move(now) {
      const t = Math.max(0, (now - begin) / duration)
      if (t >= 1) {
        map._move(to, zoom, { pinch: true, flyTo: true })
        interrupt()
        return
      }
      const u = 10 * t
      const fraction = 1 - (1 + u) * Math.exp(-u)
      const point = start.add(delta.multiplyBy(fraction))
      const nextZoom = z + dz * fraction
      // Reproject cached tiles. Request a new grid only near the target, or
      // if an unusually large zoom change would stretch one more than 4×.
      const refresh =
        Math.abs(nextZoom - gridZoom) >= 2 ||
        (Math.abs(zoom - nextZoom) < 0.075 &&
          Math.round(zoom) !== Math.round(gridZoom) &&
          Math.round(nextZoom) === Math.round(zoom))
      if (refresh) gridZoom = nextZoom
      map._move(map.unproject(point, z), nextZoom, refresh ? undefined : { pinch: true, flyTo: true })
      frame = requestAnimationFrame(move)
    }
    frame = requestAnimationFrame(move)
  }
  function shift(offset) {
    // Repeated folds retarget the intended endpoint, preserving the anchor
    // even when the previous movement hasn't come to rest yet.
    const { to, zoom } = destination || { to: map.getCenter(), zoom: map.getZoom() }
    const point = map.project(to, zoom).add(offset)
    go(map.unproject(point, zoom), zoom)
  }
  return { go, interrupt, shift }
}

// Normalised SVG length means one stroke, even on routes with many bends.
// Never draw a guessed straight connector as if it were a known street.
export function reveal(layer) {
  if (reduced.matches) return
  const line = layer.getElement()
  if (!line?.animate) return
  line.setAttribute('pathLength', '1')
  line.animate([{ strokeDasharray: '0 1' }, { strokeDasharray: '1 1' }], {
    delay: 70,
    duration: 260,
    fill: 'backwards',
    easing: 'cubic-bezier(.28,.08,.26,1)',
  })
}
