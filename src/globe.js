import { geoOrthographic, geoPath, geoGraticule10, geoContains, geoDistance } from 'd3-geo'
import { mesh, feature } from 'topojson-client'
import { terrain } from './terrain'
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
export function initGlobe(select, selectCountry) {
  const canvas = $('canvas'),
    ctx = canvas.getContext('2d'),
    pins = $('#pins')
  const project = geoOrthographic().precision(0.45)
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
  const layer = terrain(draw)
  addEventListener('roamstyle', draw)
  const small = () => w < 650
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
  const pointers = new Map()
  function resize() {
    w = innerWidth
    h = innerHeight
    const scale = Math.min(devicePixelRatio, 2)
    canvas.width = w * scale
    canvas.height = h * scale
    ctx.scale(scale, scale)
    cx = w / 2
    cy = h / 2 + (small() ? 21 : 8)
    r = Math.max(90, Math.min(w * (small() ? 0.444 : 0.37), (h - (small() ? 224 : 282)) / 2, h * 0.35))

    $('#scene').style.setProperty('--mid', cy + 'px')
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
    const R = r * zoom
    $('#scene').classList.toggle('zoomed', zoom > 1.13)
    project.translate([cx, cy]).scale(R).rotate([-lon, -lat, 0])
    ctx.clearRect(0, 0, w, h)
    ctx.lineJoin = ctx.lineCap = 'round'
    const night = document.body.dataset.style === '1'
    const hair = night ? '#e8e3d28c' : '#1c262b88'
    if (zoom < 1.13) {
      ctx.save()
      ctx.translate(cx, cy)
      const edge = R + (small() ? 12 : 24)
      disc(0, 0, edge, null, night ? '#d6d6c138' : '#15181933', 0.8)
      for (let i = 0; i < 120; i++) {
        const span = i % 30 === 0 ? 16 : i % 5 === 0 ? 7 : 2.5
        ctx.beginPath()
        ctx.moveTo(edge, 0)
        ctx.lineTo(edge + span, 0)
        ctx.strokeStyle = i === 90 ? '#fa492c' : hair
        ctx.lineWidth = i === 90 ? 2.2 : 0.75
        ctx.stroke()
        ctx.rotate(Math.PI / 60)
      }
      ctx.restore()
    }
    disc(cx, cy, R, night ? '#35494c' : '#aac2c0')
    ctx.save()
    ctx.clip()
    if (!layer(ctx, cx, cy, R, lon, lat, !!fly || pointers.size > 0))
      paint(land, '#c3c0a8', '#526974', 0.8)
    paint(grid, null, night ? '#e0e4dc75' : '#57646360', 0.42)
    paint(land, null, '#22252266', 0.7)
    paint(borders, null, '#2a342c66', 0.63)
    if (hover) paint(hover, '#fb4b283b', '#ff5438', 1.2)
    ctx.restore()
    disc(cx, cy, R, null, hair, 0.65)
    const taken = [],
      active = new Set()
    for (const city of ranked) {
      const p = [city.lon, city.lat]
      if (geoDistance(p, [lon, lat]) > 1.42) continue
      const [x, y] = project(p),
        big = favorites.includes(city.name)
      if (y < (small() ? 175 : 120) || x < 30 || x > w - 30 || y > h - 18) continue
      if (y > h - 95 && Math.abs(x - cx) < 125) continue
      const width = Math.min(110, city.name.length * (small() ? 12 : 14) + 24)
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
    requestAnimationFrame(tick)
    const dt = Math.min(80, now - frame)
    if (dt < (fly ? 14 : 36)) return
    frame = now
    if (fly) {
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
  let moved = false,
    start
  canvas.onpointerdown = (e) => {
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
    draw()
  }
  canvas.onpointerleave = () => {
    hover = null
    draw()
  }
  canvas.onpointercancel = (e) => pointers.delete(e.pointerId)
  canvas.onpointerup = (e) => {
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
  requestAnimationFrame(tick)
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
    pause() {
      paused = true
      fly = null
    },
    resume() {
      if (paused) {
        paused = false
        resize()
        requestAnimationFrame(tick)
      }
    },
  }
}
