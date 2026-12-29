import { geoProjectionMutator, geoPath, geoGraticule10, geoContains, geoDistance } from 'd3-geo'
import { borders, land, countries, candidates, favorites, rankCities } from './world'
import { terrain } from './terrain'
import { createRenderer } from './renderer'
import { aperture, orbitDistance, ease, perspective, anchoredRotation } from './camera'
import { orbitPose, drift } from './orbit'
import { approach } from './approach'

import { $, esc } from './ui'
const grid = geoGraticule10()
const clamp = (v, min, max) => Math.max(min, Math.min(max, v))
const angle = (d) => (((d % 360) + 540) % 360) - 180
export function initMap(select, selectCountry, expandAtlas) {
  const canvas = $('#controls'),
    ctx = canvas.getContext('2d'),
    pins = $('#pins')
  const lensAt = geoProjectionMutator(perspective)
  const project = lensAt(orbitDistance)
    .clipAngle((Math.acos(1 / orbitDistance) * 180) / Math.PI)
    .precision(0.45)
  const path = geoPath(project, ctx)
  let cities = [],
    ranked = [],
    w,
    h,
    r,
    cx,
    cy,
    zoom = 1,
    lon = 82,
    lat = 23,
    hover,
    frame = 0,
    idle = 0,
    fly,
    paused = false
  const buttons = new Map()
  let layer,
    renderer,
    release,
    animationFrame,
    landed = false
  try {
    renderer = createRenderer($('#planet'), draw)
  } catch (error) {
    console.warn('WebGL fallback', error)
  }
  const scene = $('#scene'),
    globe = $('#globe')
  const events = new AbortController()
  const { signal } = events
  addEventListener('roamstyle', draw, { signal })
  const small = () => w < 650
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
  const pointers = new Map()
  const sunrise = $('.sunrise')
  sunrise.hidden = !renderer
  let arrival = 0,
    flight,
    wide,
    view
  let seconds = 0,
    proximity = 0,
    mode = 'orbit'
  let previous = drift(seconds)
  const canOrbit = () => renderer && !renderer.failed
  function updateSunButton(close) {
    if ((sunrise.getAttribute('aria-pressed') === 'true') === close) return
    sunrise.setAttribute('aria-pressed', String(close))
    sunrise.title = sunrise.ariaLabel = close ? '回到全球视角' : '贴近日出'
  }
  function setLens(next, duration) {
    const target = next === 'sun' ? 1 : 0
    travel(lon, lat, 1, undefined, target, duration)
    mode = next
    updateSunButton(mode === 'sun')
  }
  sunrise.onclick = () =>
    setLens(sunrise.getAttribute('aria-pressed') === 'true' ? 'orbit' : 'sun', 2450)
  document.addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'Escape' && !paused && !flight && (mode === 'sun' || proximity > 0.6))
        setLens('orbit', 1600)
    },
    { signal },
  )
  function resize() {
    if (paused) return
    w = innerWidth
    h = innerHeight
    const scale = Math.min(devicePixelRatio, 2, Math.sqrt(6200000 / (w * h)))
    canvas.width = w * scale
    canvas.height = h * scale
    ctx.scale(scale, scale)
    wide = matchMedia('(min-width: 900px) and (min-aspect-ratio: 6/5)').matches
    cx = w * (wide ? 0.635 : 0.5)
    // Stacked actions sit below the globe in portrait and beside it in landscape.
    const beside = w >= 520 && w / h >= 1.4
    const top = small() ? 138 : 110
    const bottom = beside ? 42 : 138
    r = wide
      ? Math.min(w * 0.302, h * 0.456)
      : Math.max(82, Math.min(small() ? w / 2 - 15 : w * 0.455, (h - top - bottom) / 2))
    cy = wide ? h / 2 : clamp(h / 2 + (small() ? 18 : 4), top + r, h - bottom - r)
    draw()
  }
  function paint(shape, fill, stroke, width) {
    ctx.beginPath()
    path(shape)
    if (fill) {
      ctx.fillStyle = fill
      ctx.fill()
    }
    if (stroke) {
      ctx.lineWidth = width
      ctx.strokeStyle = stroke
      ctx.stroke()
    }
  }
  function disc(x, y, r, fill, stroke, width) {
    ctx.beginPath()
    ctx.arc(x, y, r, 0, 2 * Math.PI)
    if (fill) {
      ctx.fillStyle = fill
      ctx.fill()
    }
    if (stroke) {
      ctx.strokeStyle = stroke
      ctx.lineWidth = width
      ctx.stroke()
    }
  }
  function draw() {
    if (paused) return
    if (!canOrbit()) {
      proximity = 0
      sunrise.hidden = true
    }
    const centre = flight?.point || [lon, lat]
    const pose = orbitPose(proximity, w, h, cx, cy, r, zoom, seconds)
    const x = flight?.point ? cx + flight.dx : pose.x
    const y = flight?.point ? cy + flight.dy : pose.y
    const focal = flight?.point ? r * aperture * zoom : pose.focal
    const distance = flight?.distance ?? pose.distance
    const R = focal / Math.sqrt(distance * distance - 1)
    const [longitude, latitude] = centre
    const night = ease((proximity - 0.48) / 0.34)
    if (!fly && !flight) updateSunButton(mode === 'sun' || proximity > 0.7)
    globe.classList.toggle('shadow', proximity > 0.39)
    globe.classList.toggle('dusk', night > 0.425)
    const sun = pose.sun
    const rendered = renderer?.draw({
      width: w,
      height: h,
      cx: x,
      cy: y,
      lon: longitude,
      lat: latitude,
      focal,
      distance,
      sun,
      night,
      arrival,
      moving: !!fly || !!flight || pointers.size > 0,
    })
    scene.classList.toggle('zoomed', zoom > 1.13)
    if (view?.distance !== distance && !flight) {
      lensAt(distance).clipAngle((Math.acos(1 / distance) * 180) / Math.PI)
    }
    view = { x, y, radius: R, distance, focal }
    project.translate([x, y]).scale(R).rotate([-longitude, -latitude, 0])
    ctx.clearRect(0, 0, w, h)
    ctx.lineJoin = ctx.lineCap = 'round'
    ctx.globalAlpha = 1
    if (!rendered) {
      if (!renderer || renderer.failed) layer ??= terrain(draw)
      ctx.save()
      ctx.globalAlpha = 1 - ease((arrival - 0.65) / 0.35)
      disc(x, y, R, '#7e9db4')
      ctx.clip()
      if (!layer?.(ctx, x, y, R, longitude, latitude, !!fly || !!flight || pointers.size > 0))
        paint(land, '#d7d3c8', '#526974', 0.8)
      ctx.restore()
    }
    if (flight?.point) {
      flight.sight(ctx, flight, x, y)
      globe.classList.toggle('handoff', arrival > 0.505)
      if (!rendered) globe.style.opacity = 1 - ease((arrival - 0.56) / 0.37)
    }
    const visibility = (1 - ease((proximity - 0.44) / 0.21)) * (1 - ease(arrival / 0.18))
    if (pins.hidden !== visibility <= 0) pins.hidden = visibility <= 0
    pins.style.opacity = visibility
    if (visibility <= 0) return
    ctx.globalAlpha = visibility
    if (zoom < 1.13 && !flight && proximity < 0.34) {
      const orbit = 1 - ease((proximity - 0.07) / 0.27)
      ctx.save()
      ctx.globalAlpha *= orbit
      ctx.translate(x, y)
      const edge = R + (small() ? 10 : 16)
      disc(0, 0, edge, null, '#171b2233', 0.7)
      ctx.rotate((orbit - 1) * 1.2)
      for (let i = 0; i < 144; i++) {
        const span = i % 36 === 0 ? (small() && i % 72 === 0 ? 4 : 11) : i % 6 === 0 ? 6 : 2
        ctx.beginPath()
        ctx.moveTo(edge, 0)
        ctx.lineTo(edge + span, 0)
        ctx.strokeStyle = i === 108 ? '#ff0025' : '#15181e77'
        ctx.lineWidth = i === 108 ? 2.3 : 0.7
        ctx.stroke()
        ctx.rotate(Math.PI / 72)
      }
      ctx.beginPath()
      ctx.arc(0, 0, edge, -2.12, -1.57)
      ctx.strokeStyle = '#ff0025'
      ctx.lineWidth = 2
      ctx.stroke()
      ctx.restore()
    }
    if (!flight) {
      paint(grid, null, '#fbfbffc2', 0.45)
      paint(borders, null, '#22273970', 0.55)
      if (hover) paint(hover, '#ff00221c', '#ff0025', 1.15)
    }
    if (flight) return
    const taken = [],
      active = new Set()
    for (const city of ranked) {
      const p = [city.lon, city.lat]
      if (geoDistance(p, [lon, lat]) > Math.acos(1 / distance) - 0.022) continue
      const [x, y] = project(p),
        big = favorites.includes(city.name)
      if (y < (wide ? 60 : small() ? 166 : 118) || x < 24 || x > w - 24 || y > h - 20) continue
      if (wide && x < w * 0.32 && y > h * 0.28 && y < h * 0.74) continue
      if (y > h - 95 && Math.abs(x - cx) < 125) continue
      const width = Math.min(110, city.name.length * (small() ? 12 : 14) + 14)
      if (x < width / 2 + 2 || x > w - width / 2 - 2) continue
      const tall = 42
      const box = [x - width / 2 - 7, y - tall - 6, x + width / 2 + 7, y + 9]
      if (taken.some(([a, b, c, d]) => a < box[2] && c > box[0] && b < box[3] && d > box[1])) continue
      if (!big && zoom < 1.3) continue
      if (taken.length >= (small() ? 5 : 7) * Math.min(zoom, 2)) break
      taken.push(box)
      active.add(city)
      if (!buttons.has(city)) {
        const b = document.createElement('button')
        b.className = 'pin'
        b.innerHTML = '<span>' + esc(city.name) + '</span><b></b>'

        b.onpointerdown = (event) => press(event, city)
        b.onclick = (event) => {
          if (!event.detail) select(city) // Keyboard or assistive activation.
        }
        b.onpointerenter = () => {
          idle = performance.now() + 1800
        }
        buttons.set(city, b)
        pins.append(b)
      }
      buttons.get(city).style.transform =
        'translate3d(' + x + 'px,' + y + 'px,0) translate(-50%,calc(-100% + 6px))'
    }
    for (const [city, b] of buttons)
      if (!active.has(city)) {
        b.remove()
        buttons.delete(city)
      }
  }
  function tick(now) {
    if (paused) return
    animationFrame = requestAnimationFrame(tick)
    if (document.hidden) return
    const dt = Math.min(80, now - frame)
    // Full cadence during play. Slow rotation needs only a fraction of a pixel per frame.
    const animated = fly || flight
    if (dt < (renderer && animated ? 7 : 30)) return
    frame = now
    if (flight) {
      Object.assign(flight, flight.sample(now, w, h, cx, cy))
      arrival = flight.t
      zoom = flight.zoom
      proximity = flight.origin * (1 - ease(arrival / 0.44))
      draw()
      if (arrival === 1) flight.done()
    } else if (fly) {
      const t = clamp((now - fly.start) / fly.duration, 0, 1),
        f = ease(t)
      proximity = fly.s + fly.ds * f
      lon = angle(fly.lon + fly.dx * f)
      lat = fly.lat + fly.dy * f
      zoom = fly.z + fly.dz * f
      if (t === 1) {
        if (fly.s + fly.ds === 0 && zoom === 1) {
          seconds = 0
          previous = drift(0)
        }
        const cb = fly.callback
        fly = null
        cb?.()
      }
      draw()
    } else if (
      !reduced &&
      now > idle &&
      !pointers.size &&
      !pins.querySelector(':hover') &&
      !$('#destination:focus-within') &&
      !$('dialog[open]')
    ) {
      hover = null
      seconds += dt / 1000
      const current = drift(seconds)
      if (canOrbit() && mode === 'orbit' && zoom === 1) {
        const next = proximity + (current.proximity - proximity) * (1 - Math.exp(-dt / 1250))
        lon = angle(lon + current.longitude - previous.longitude + 8 * (next - proximity))
        lat = clamp(lat + current.latitude - previous.latitude - 13 * (next - proximity), -80, 80)
        proximity = next
      } else lon = angle(lon + dt * (mode === 'sun' ? 0.00078 : 0.00125))
      previous = current
      draw()
    }
  }
  function travel(x = 82, y = 23, z = 1, callback, target = 0, duration) {
    mode = 'orbit'
    updateSunButton(false)
    idle = performance.now() + 3500

    hover = null
    fly = {
      lon,
      lat,
      z: zoom,
      s: proximity,
      ds: target - proximity,
      dx: angle(x - lon),
      dy: y - lat,
      dz: z - zoom,
      start: performance.now(),
      duration: reduced ? 1 : (duration ?? Math.max(callback ? 820 : 530, proximity * 1580)),
      callback,
    }
  }
  function takeControl() {
    if (!fly) return
    fly = null
    mode = 'orbit'
    updateSunButton(proximity > 0.7)
  }
  function magnify(f, x = w / 2, y = h / 2) {
    takeControl()
    idle = performance.now() + 6000
    const unit = view.radius / zoom
    const old = zoom
    const updated = clamp(zoom * f, 0.68, 7)
    if (updated === old) return
    const cursor = Math.hypot(x - view.x, y - view.y)
    if (cursor < unit * Math.min(old, updated) * 0.99) {
      const fixed = project.invert([x, y])
      const [lng, tilt] = anchoredRotation(
        fixed,
        (x - view.x) / (unit * updated),
        (view.y - y) / (unit * updated),
        lat,
        view.distance,
      )
      lon = angle(lng)
      lat = tilt
    }
    zoom = updated
    if (old <= 1.3 && zoom > 1.3) expandAtlas()
    hover = null
    view.radius = unit * zoom
    project.scale(view.radius).rotate([-lon, -lat, 0])
    nextFrame()
  }
  function locate(x, y) {
    if (Math.hypot(x - view.x, y - view.y) > view.radius) return
    const p = project.invert([x, y])
    return countries.find((c) => geoContains(c, p))
  }
  let drawing = 0
  function nextFrame() {
    if (drawing) return
    drawing = requestAnimationFrame(() => {
      drawing = 0
      draw()
    })
  }
  let moved = false,
    start,
    pressedCity
  function press(e, city) {
    if (e.button !== 0) return
    // A label can move or be replaced by the full atlas between down and up.
    // Capture on the stable canvas so dragging from a label rotates the globe.
    canvas.setPointerCapture(e.pointerId)
    pointers.set(e.pointerId, e)
    takeControl()
    hover = null
    moved = pointers.size > 1
    start = e
    pressedCity = city
  }
  canvas.onpointerdown = (e) => press(e)
  const dragged = (e) =>
    Math.hypot(e.clientX - start.clientX, e.clientY - start.clientY) >
    (pressedCity && e.pointerType === 'touch' ? 8 : 4)
  canvas.onpointermove = (e) => {
    const prev = pointers.get(e.pointerId),
      x = e.clientX,
      y = e.clientY
    if (!prev) {
      const focus = proximity > 0.57 ? null : locate(x, y)
      if (focus) idle = performance.now() + 2100
      if (focus !== hover) {
        hover = focus
        draw()
      }
      return
    }
    if (dragged(e)) moved = true
    pointers.set(e.pointerId, e)
    if (!moved) return
    if (pointers.size > 1) {
      const other = [...pointers.values()].find((p) => p !== e)
      const gap = (p) => Math.max(10, Math.hypot(other.clientX - p.clientX, other.clientY - p.clientY))
      magnify(gap(e) / gap(prev), (other.clientX + x) / 2, (other.clientY + y) / 2)
      return
    }
    lon = angle(lon - ((x - prev.clientX) * 66) / (r * zoom))
    lat = clamp(lat + ((y - prev.clientY) * 66) / (r * zoom), -80, 80)
    nextFrame()
  }
  canvas.onpointerleave = () => {
    hover = null
    draw()
  }
  canvas.onpointercancel = (e) => pointers.delete(e.pointerId)
  canvas.onpointerup = async (e) => {
    if (!pointers.delete(e.pointerId)) return
    idle = performance.now() + 4200
    if (moved || dragged(e)) {
      draw()
      return
    }
    if (pressedCity) return select(pressedCity)
    const x = e.clientX,
      y = e.clientY,
      f = locate(x, y)
    if (Math.hypot(x - view.x, y - view.y) > view.radius) return
    const c = project.invert([x, y])
    const clicked = start
    await expandAtlas()
    if (start !== clicked || paused || flight) return
    const shortlist = candidates(cities, f?.properties.code, c, zoom)
    if (!shortlist.length) return
    if (shortlist.length === 1) return select(shortlist[0])
    travel(...c, Math.max(zoom, 1.6))
    selectCountry(shortlist)
  }
  canvas.onwheel = (e) => {
    e.preventDefault()
    magnify(Math.exp(-clamp(e.deltaY, -120, 120) * 0.002), e.clientX, e.clientY)
  }
  canvas.onkeydown = (e) => {
    const delta = { ArrowLeft: [-15, 0], ArrowRight: [15, 0], ArrowUp: [0, 12], ArrowDown: [0, -12] }[
      e.key
    ]
    if (delta) travel(lon + delta[0], clamp(lat + delta[1], -80, 80), zoom)
  }
  $('.reset').onclick = () => travel()
  $('.brand').onclick = () => travel()
  $('.zoom button').onclick = () => magnify(1.35)
  $('.zoom button:last-child').onclick = () => magnify(1 / 1.35)
  addEventListener('resize', resize, { signal })
  resize()
  animationFrame = requestAnimationFrame(tick)
  return {
    setCities(list) {
      cities = list
      ranked = rankCities(list)
      draw()
    },
    travel,
    land(city) {
      if (reduced) return Promise.resolve()
      fly = null
      hover = null
      const lens = approach(city, [lon, lat], r, view.focal / (aperture * r), landed, view)
      landed = true
      return new Promise((resolve) => {
        const finish = () => flight?.done()
        const timeout = setTimeout(finish, lens.duration + 80)
        const skip = (e) => {
          if (e.type !== 'keydown' || e.key === 'Escape') finish()
        }
        document.addEventListener('keydown', skip)
        document.addEventListener('pointerdown', skip)
        document.addEventListener('wheel', skip, { passive: true })
        flight = {
          ...lens,
          origin: proximity,
          done() {
            clearTimeout(timeout)
            document.removeEventListener('keydown', skip)
            document.removeEventListener('pointerdown', skip)
            document.removeEventListener('wheel', skip)
            lens.clear()
            globe.classList.remove('handoff')
            flight = null
            arrival = 0
            zoom = 1
            proximity = 0
            resolve()
          },
        }
      })
    },
    pause() {
      if (paused) return
      paused = true
      cancelAnimationFrame(animationFrame)
      cancelAnimationFrame(drawing)
      drawing = 0
      const planet = $('#planet')
      planet.width = planet.height = 1
      fly = null
      canvas.width = canvas.height = 1
      release = setTimeout(() => {
        renderer?.dispose()
        renderer = null
        layer = null
      }, 12000)
    },
    dispose() {
      flight?.done()
      this.pause()
      clearTimeout(release)
      events.abort()
      renderer?.dispose()
      globe.classList.remove('shadow', 'dusk')
      globe.style.opacity = ''
      scene.classList.remove('zoomed')
      sunrise.onclick = null
      updateSunButton(false)
      pins.hidden = false
      pins.style.opacity = ''
      for (const event of [
        'pointerdown',
        'pointerup',
        'pointermove',
        'pointerleave',
        'pointercancel',
        'wheel',
        'keydown',
      ])
        canvas['on' + event] = null
    },
    resume() {
      flight?.done()
      globe.style.opacity = ''
      if (paused) {
        clearTimeout(release)
        if (!renderer)
          try {
            renderer = createRenderer($('#planet'), draw)
          } catch {}
        paused = false
        pins.style.opacity = 1
        resize()
        animationFrame = requestAnimationFrame(tick)
      }
    },
  }
}
