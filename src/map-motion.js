import { DomEvent } from 'leaflet'

// Leaflet 1.9's flyTo frames keep marker positions, vector layers and the
// tile grid in one projection. Use the same update path with a shorter,
// critically damped move in Mercator space, without the extra zoom-out.
const reduced = matchMedia('(prefers-reduced-motion: reduce)')
export function mapCamera(map) {
  const node = map.getContainer()
  let frame = 0,
    destination,
    gesture
  const interrupt = () => {
    if (!frame) return
    cancelAnimationFrame(frame)
    frame = 0
    destination = null
    gesture = null
    node.classList.remove('gliding')
    // Finalise the grid even on a same-zoom pan or an interrupted glide.
    map.fire('zoom')
    map._moveEnd(true)
  }
  // One gesture owns one camera move. Leaflet's default wheel handler calls
  // setView for every step, discarding even the tiles still under the cursor.
  function zoomAt(next) {
    const z = map.getZoom()
    if (next === z) return
    const center = map.unproject(map.project(gesture.anchor, next).subtract(gesture.offset), next)
    // Fill newly exposed edges on the way out. Zooming in can reuse a
    // cropped parent for longer without exposing any part of the background.
    const refresh =
      next - gesture.grid >= 1.75 || next - gesture.grid < -0.5 || Math.floor(next) < Math.floor(z)
    if (refresh) gesture.grid = Math.round(next)
    map._move(center, next, refresh ? undefined : { pinch: true, flyTo: true })
  }
  function zoomFrame(now) {
    const finish = now - gesture.time >= 155
    const step = finish || reduced.matches ? 1 : 1 - Math.exp(-Math.max(0, now - gesture.prev) / 40)
    gesture.prev = now
    const z = map.getZoom()
    const target = map._limitZoom(gesture.goal)
    zoomAt(z + (target - z) * step)
    if (finish) interrupt()
    else frame = requestAnimationFrame(zoomFrame)
  }
  function zoomBy(delta, cursor) {
    const now = performance.now()
    if (!gesture) {
      interrupt()
      map._stop()
      const z = map.getZoom()
      if ((delta > 0 && z >= map.getMaxZoom()) || (delta < 0 && z <= map.getMinZoom())) return
      gesture = { goal: z, grid: Math.round(z), prev: now - 12 }
      map._moveStart(true)
      node.classList.add('gliding')
      frame = requestAnimationFrame(zoomFrame)
    }
    const middle = map.getSize().divideBy(2)
    const point = cursor || middle
    if (!gesture.point?.equals(point)) {
      gesture.point = point
      gesture.offset = point.subtract(middle)
      gesture.anchor = map.containerPointToLatLng(point)
    }
    gesture.time = now
    gesture.goal = Math.max(map.getMinZoom(), Math.min(map.getMaxZoom(), gesture.goal + delta))
  }
  function wheel(e) {
    const pixels = DomEvent.getWheelDelta(e)
    if (!pixels) return
    DomEvent.stop(e)
    zoomBy(Math.max(-2, Math.min(2, pixels / 45)), map.mouseEventToContainerPoint(e))
  }
  map.scrollWheelZoom.disable()
  node.addEventListener('wheel', wheel, { passive: false })
  const events = ['pointerdown', 'keydown']
  for (const type of events) node.addEventListener(type, interrupt, { capture: true, passive: true })
  map.once('unload', () => {
    cancelAnimationFrame(frame)
    node.removeEventListener('wheel', wheel)
    for (const type of events) node.removeEventListener(type, interrupt, true)
  })
  function go(to, zoom, animate = true) {
    if (gesture) interrupt()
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
  const view = () => destination || { to: map.getCenter(), zoom: map.getZoom() }
  function shift(offset) {
    // Repeated folds retarget the intended endpoint, preserving the anchor
    // even when the previous movement hasn't come to rest yet.
    const { to, zoom } = view()
    const point = map.project(to, zoom).add(offset)
    go(map.unproject(point, zoom), zoom)
  }
  return { go, interrupt, shift, zoomBy, view }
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
