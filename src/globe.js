import { geoProjection, geoInterpolate, geoPath, geoGraticule10, geoContains, geoDistance } from 'd3-geo'
import { mesh, feature } from 'topojson-client'
import { terrain } from './terrain'
import { createRenderer } from './renderer'
import { aperture, orbitDistance, earthRadius, ease, perspective, descent } from './camera'
import world from './earth.json'

import { $, esc } from './ui'
const borders = mesh(world, world.objects.countries, (a, b) => a !== b)
const land = feature(world, world.objects.land)
const countries = feature(world, world.objects.countries).features
const grid = geoGraticule10()
const clamp = (v, min, max) => Math.max(min, Math.min(max, v))
const angle = (d) => (((d % 360) + 540) % 360) - 180
const favorites =
  '东京 巴黎 北京 开罗 新德里 悉尼 新加坡 莫斯科 纽约 伦敦 里约热内卢 洛杉矶 开普敦 迪拜 伊斯坦布尔 内罗毕 墨西哥城 布宜诺斯艾利斯 温哥华 曼谷 马德里 雷克雅未克 利马 奥克兰 罗马 旧金山 檀香山'.split(
    ' ',
  )
export function initGlobe(select, selectCountry, expandAtlas) {
  const canvas = $('#controls'),
    ctx = canvas.getContext('2d'),
    pins = $('#pins')
  const project = geoProjection(perspective(orbitDistance))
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
  let layer, renderer, release, animationFrame
  try {
    renderer = createRenderer($('#planet'), draw)
  } catch (error) {
    console.warn('WebGL fallback', error)
  }
  const scene = $('#scene'),
    globe = $('#globe')
  addEventListener('roamstyle', draw)
  const small = () => w < 650
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
  const pointers = new Map()
  let opening = reduced ? 1 : 0,
    arrival = 0,
    flight,
    begin,
    wide
  function finishIntro() {
    opening = 1
    scene.classList.remove('opening')
    draw()
  }
  if (!reduced) scene.classList.add('opening')
  document.addEventListener('focusin', (e) => {
    if (e.target.closest('#destination') && opening < 1) finishIntro()
  })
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
    cy = h / 2 + (wide ? 0 : small() ? 18 : 4)
    r = wide
      ? Math.min(w * 0.302, h * 0.456)
      : Math.max(98, Math.min(w * (small() ? 0.55 : 0.455), (h - (small() ? 205 : 182)) / 2))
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
    const orbit = ease(opening)
    const centre = flight?.point || [lon, lat]
    const x = cx + w * 0.025 * (1 - orbit) + (flight?.dx || 0)
    const y = cy + h * 0.075 * (1 - orbit) + (flight?.dy || 0)
    const focal = r * aperture * zoom
    const distance = flight?.distance ?? orbitDistance + 5.6 * (1 - orbit)
    const R = focal / Math.sqrt(distance * distance - 1)
    const longitude = centre[0] - 52 * (1 - orbit)
    const latitude = centre[1] + 12 * (1 - orbit)
    const rendered = renderer?.draw({
      width: w,
      height: h,
      cx: x,
      cy: y,
      lon: longitude,
      lat: latitude,
      focal,
      distance,
      opening,
      arrival,
      moving: !!fly || !!flight || opening < 1 || pointers.size > 0,
    })
    scene.classList.toggle('zoomed', zoom > 1.13)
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
      if (
        !layer?.(
          ctx,
          x,
          y,
          R,
          longitude,
          latitude,
          !!fly || !!flight || opening < 1 || pointers.size > 0,
        )
      )
        paint(land, '#d7d3c8', '#526974', 0.8)
      ctx.restore()
    }
    const visibility = ease((opening - 0.54) / 0.46) * (1 - ease(arrival / 0.18))
    pins.style.opacity = visibility
    if (visibility <= 0) return
    ctx.globalAlpha = visibility
    if (zoom < 1.13) {
      ctx.save()
      ctx.translate(x, y)
      const edge = R + (small() ? 10 : 16)
      disc(0, 0, edge, null, '#171b2233', 0.7)
      ctx.rotate((orbit - 1) * 1.2)
      for (let i = 0; i < 144; i++) {
        const span = i % 36 === 0 ? 11 : i % 6 === 0 ? 6 : 2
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
    if (flight || opening < 0.6) return
    const taken = [],
      active = new Set()
    for (const city of ranked) {
      const p = [city.lon, city.lat]
      if (geoDistance(p, [lon, lat]) > 1.345) continue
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

        b.onclick = () => select(city)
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
    const animated = fly || flight || opening < 1
    if (dt < (renderer && animated ? 7 : 30)) return
    frame = now
    if (flight) {
      arrival = Math.min(1, (now - flight.start) / 1900)
      flight.point = flight.arc(ease(arrival / 0.51))
      zoom = flight.zoom + (1 - flight.zoom) * ease(arrival / 0.45)
      const drop = ease((arrival - 0.24) / 0.76)
      flight.distance = 1 + flight.height(drop) / earthRadius
      const mobile = w <= 700
      flight.dx = (w / 2 - cx + (mobile ? 0 : 183)) * drop
      flight.dy = (h / 2 - cy - (mobile ? Math.min(h * 0.2, 190) : 0)) * drop
      globe.style.opacity = 1 - ease((arrival - 0.76) / 0.24)
      draw()
      if (arrival === 1) flight.done()
    } else if (opening < 1) {
      begin ??= now
      opening = Math.min(1, (now - begin) / 2200)
      if (opening === 1) finishIntro()
      else draw()
    } else if (fly) {
      const t = clamp((now - fly.start) / fly.duration, 0, 1),
        f = 1 - (1 - t) ** 3
      lon = angle(fly.lon + fly.dx * f)
      lat = fly.lat + fly.dy * f
      zoom = fly.z + fly.dz * f
      if (t === 1) {
        const cb = fly.callback
        fly = null
        cb?.()
      }
      draw()
    } else if (
      !reduced &&
      now > idle &&
      !pointers.size &&
      !hover &&
      !pins.querySelector(':hover') &&
      !$('#destination:focus-within') &&
      !$('dialog[open]')
    ) {
      lon = angle(lon + dt * 0.00125)
      draw()
    }
  }
  function travel(x = 82, y = 23, z = 1, callback) {
    if (opening < 1) finishIntro()
    idle = performance.now() + 3500
    hover = null
    fly = {
      lon,
      lat,
      z: zoom,
      dx: angle(x - lon),
      dy: y - lat,
      dz: z - zoom,
      start: performance.now(),
      duration: reduced ? 1 : callback ? 820 : 530,
      callback,
    }
  }
  function magnify(f, x = cx, y = cy) {
    fly = null
    idle = performance.now() + 6000
    const a = project.invert([x, y])
    zoom = clamp(zoom * f, 0.68, 7)
    if (zoom > 1.3) expandAtlas()
    const b = project.scale(r * zoom).invert([x, y])
    if (Math.hypot(x - cx, y - cy) < r * zoom * 0.95) {
      lon = angle(lon + angle(a[0] - b[0]))
      lat = clamp(lat + a[1] - b[1], -80, 80)
    }
    draw()
  }
  function locate(x, y) {
    if (Math.hypot(x - cx, y - cy) > r * zoom) return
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
    start
  canvas.onpointerdown = (e) => {
    if (opening < 1) finishIntro()
    canvas.setPointerCapture(e.pointerId)
    pointers.set(e.pointerId, e)
    fly = null
    hover = null
    moved = pointers.size > 1
    start = e
  }
  canvas.onpointermove = (e) => {
    const prev = pointers.get(e.pointerId),
      x = e.clientX,
      y = e.clientY
    if (!prev) {
      const focus = locate(x, y)
      if (focus !== hover) {
        hover = focus
        draw()
      }
      return
    }
    if (Math.hypot(x - start.clientX, y - start.clientY) > 4) moved = true
    pointers.set(e.pointerId, e)
    if (!moved) return
    if (pointers.size > 1) {
      const other = [...pointers.values()].find((p) => p !== e)
      const gap = (p) => Math.max(10, Math.hypot(other.clientX - p.clientX, other.clientY - p.clientY))
      magnify(gap(e) / gap(prev))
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
    pointers.delete(e.pointerId)
    idle = performance.now() + 4200
    if (moved) {
      draw()
      return
    }
    const x = e.clientX,
      y = e.clientY,
      f = locate(x, y)
    if (Math.hypot(x - cx, y - cy) > r * zoom) return
    const c = project.invert([x, y])
    const clicked = start
    await expandAtlas()
    if (start !== clicked || paused || flight) return
    let group = cities.filter((city) => city.code === f?.properties.code)
    const dist = (city) => geoDistance([city.lon, city.lat], c)
    if (!group.length)
      group = cities
        .filter((city) => dist(city) < 0.08)
        .sort((a, b) => dist(a) - dist(b))
        .slice(0, 1)
    if (!group.length) return
    if (group.length === 1) return select(group[0])
    // At high zoom the clicked neighbourhood matters more than prominence.
    const score = (city, i) => 1.05 / (1 + i * 0.19) + 1.48 * Math.exp(-dist(city) * zoom * 13)
    const nearby = group
      .map((city, i) => ({ city, score: score(city, i) }))
      .sort((a, b) => b.score - a.score)
    const shortlist = [
      ...new Set([...nearby.slice(0, zoom > 2.5 ? 4 : 2).map((r) => r.city), ...group]),
    ].slice(0, 5)
    travel(...c, Math.max(zoom, 1.6))
    selectCountry(shortlist)
  }
  canvas.onwheel = (e) => {
    e.preventDefault()
    if (opening < 1) finishIntro()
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
  addEventListener('resize', resize)
  resize()
  animationFrame = requestAnimationFrame(tick)
  return {
    setCities(list) {
      cities = list
      ranked = [
        ...new Set([
          ...favorites.map((n) => cities.find((c) => c.name === n)).filter(Boolean),
          ...cities.slice(0, 550),
        ]),
      ]
      draw()
    },
    travel,
    land(city) {
      if (reduced) return Promise.resolve()
      fly = null
      opening = 1
      hover = null
      scene.classList.remove('opening')
      renderer?.approach(city)
      return new Promise((resolve) => {
        const timeout = setTimeout(() => flight?.done(), 1980)
        flight = {
          start: performance.now(),
          height: descent(city, r),
          arc: geoInterpolate([lon, lat], [city.lon, city.lat]),
          zoom,
          done() {
            clearTimeout(timeout)
            renderer?.cancel()
            flight = null
            arrival = 0
            zoom = 1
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
