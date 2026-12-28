import Sortable from 'sortablejs'
import { createMap } from './city-map'
import { getPlaces } from './places'
import { getMetro } from './transit'
import { initial, build, count, legs } from './itinerary'
import { setupHTML } from './setup'
import { bindCalendar } from './calendar'
import { dayHTML, chooseMode, editStop, colors } from './day'
import { finder } from './finder'
import { persist } from './storage'
import { $, btn, esc, icon, modal, dialog, toast } from './ui'
import { themePicker } from './theme'
import './planner.css'

export function openPlanner(city, trip, exit, showTrips) {
  const root = $('#planner')
  root.innerHTML = `<div id="map"></div>
 <div class="citybar">${btn('home', 'ArrowLeft', '返回地球', 'capsule')}<button data-act="overview" class="capsule city-name">${esc(city.name)}${icon('LocateFixed', 18)}</button></div>
 <div class="top-right">${btn('metro', 'TrainFront', '地铁线路', 'capsule')}${btn('theme', 'Layers', '地图样式', 'capsule')}${btn('trips', 'Luggage', '我的旅行', 'capsule')}</div>
 <div id="lines" hidden></div>
 <section id="card" class="paper"><div id="body"></div>${btn('fold', 'ChevronUp', '收起', 'round fold')}</section>
 <button id="openCard" data-act="fold" class="capsule" hidden></button>
 <button id="cancelPin" data-act="cancel-pin" class="capsule" hidden>点地图选位置 ${icon('X', 17)}</button>
 <div class="tools">${btn('fit', 'Maximize', '全览路线', 'capsule')}<div class="capsule zoom">${btn('in', 'Plus', '放大', '')}${btn('out', 'Minus', '缩小', '')}</div></div>`
  const card = $('#card'),
    body = $('#body'),
    chip = $('#openCard'),
    cancelPin = $('#cancelPin')
  const map = createMap(city, mapPlace, mapClick)
  let stage = trip ? -1 : 0,
    draft = trip ? structuredClone(trip) : initial(),
    planning = !!trip
  let places = [],
    network,
    rail = false,
    folded = false,
    searchKey,
    picking,
    dead = false,
    cleanup,
    drag,
    segments = [],
    pending = []
  let lineIndex = -1
  const lineBar = $('#lines')
  function displayLines() {
    lineBar.hidden = !rail || !network?.lines.length
    if (lineBar.hidden) return
    lineBar.innerHTML = network.lines
      .map(
        (l, i) =>
          `<button data-act="line-${i}" style="--line-color:${/^#[a-f0-9]{6}$/i.test(l.color) ? l.color : '#243651'}" aria-pressed="${i === lineIndex}">${esc(l.name)}</button>`,
      )
      .join('')
    if (lineIndex >= 0)
      $('[aria-pressed=true]', lineBar)?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }
  const day = () => trip?.day || 0
  const route = () => (planning ? trip.days[day()] : [])
  const color = () => colors[day() % colors.length]
  const hotelIndex = (k) => Number(k.slice(5))
  function updateMap() {
    const preview = planning
      ? route()
      : [draft.arrival, ...new Set(draft.hotels), draft.departure].filter(Boolean)
    const selected = network?.lines[lineIndex]
    const overlay = selected
      ? {
          lines: [selected],
          stations: network.stations
            .filter((s) => s.lines.includes(selected.id))
            .map((s) => ({ ...s, lines: [selected.id] })),
        }
      : network
    map.show(places, preview, segments, color(), overlay, rail, folded)
  }
  function render() {
    cleanup?.()
    cleanup = null
    drag?.destroy()
    drag = null
    card.hidden = folded
    chip.hidden = !folded || !!picking
    cancelPin.hidden = !picking
    card.style.setProperty('--day', color())
    chip.innerHTML =
      icon(planning ? 'Route' : 'CalendarDays') +
      (planning ? 'D' + (day() + 1) + ' · ' + route().length + ' 站' : '行程设置') +
      icon('ChevronDown', 16)
    segments = legs(route(), network)
    updateMap()
    if (folded) return
    body.onclick = null
    const scroll = $('.stops', body)?.scrollTop || 0
    if (searchKey) {
      const kind = searchKey === 'spot' ? 'all' : searchKey.startsWith('hotel') ? 'hotel' : 'station'
      cleanup = finder(
        body,
        city,
        places,
        kind,
        choose,
        (name) => {
          picking = { name, kind }
          folded = true
          render()
        },
        () => {
          searchKey = null
          render()
        },
      )
    } else if (!planning) {
      body.innerHTML = setupHTML(draft, stage, !!trip)
      if (stage === 0) bindCalendar(body, draft, render)
    } else {
      body.innerHTML = dayHTML(trip, route(), segments)
      const days = $('.days', body),
        active = $('.active', days)
      days.scrollLeft = active.offsetLeft - days.offsetLeft - (days.clientWidth - active.offsetWidth) / 2
      const stops = $('.stops', body)
      stops.scrollTop = scroll
      drag = new Sortable(stops, {
        handle: '.drag',
        animation: 160,
        ghostClass: 'ghost',
        onEnd: (e) => move(e.oldIndex, e.newIndex),
      })
    }
  }
  function save(fit = false) {
    persist(trip)
    render()
    if (fit) map.fit()
  }
  function move(from, to) {
    if (from === to) return
    const path = route()
    path.splice(to, 0, path.splice(from, 1)[0])
    save()
  }
  function remove(i) {
    const path = route(),
      [removed] = path.splice(i, 1)
    save(true)
    toast('已移除 ' + removed.name, () => {
      if (dead || !trip.days.includes(path)) return
      path.splice(i, 0, removed)
      save(true)
    })
  }
  function note(i) {
    const p = route()[i]
    map.focus(p)
    editStop(
      p,
      i,
      route().length,
      () => save(),
      () => remove(i),
      move,
    )
  }
  function assign(key, p) {
    if (key.startsWith('hotel')) {
      if (draft.split) draft.hotels[hotelIndex(key)] = p
      else draft.hotels = Array(Math.max(1, count(draft) - 1)).fill(p)
    } else draft[key] = p
  }
  function choose(p) {
    const key = searchKey
    searchKey = null
    picking = null
    folded = false
    map.focus(null)
    if (planning) {
      const path = route()
      if (path.some((x) => x.id === p.id && !x.anchor)) {
        render()
        toast('已在今天的路线里')
        return
      }
      const pos = path.at(-1)?.anchor === 'end' ? path.length - 1 : path.length
      path.splice(pos, 0, { ...p })
      save(true)
      $('.stop:nth-child(' + (pos + 1) + ')', body)?.scrollIntoView({ block: 'nearest' })
    } else {
      assign(key, p)
      if (key === 'arrival' && !draft.departure) draft.departure = p
      render()
      map.focus(p)
    }
  }
  function mapClick({ lat, lng }) {
    if (!picking) return
    const { name, kind } = picking
    dialog(
      '地图选点',
      `<input class="manual" maxlength="90" placeholder="地点名称" value="${esc(name)}"><button class="primary">确认</button>`,
    )
    const input = $('.manual', modal)
    input.focus()
    input.onkeydown = (e) => {
      if (e.key === 'Enter' && !e.isComposing) $('.primary', modal).click()
    }
    $('.primary', modal).onclick = () => {
      if (!input.value.trim()) {
        input.focus()
        return
      }
      modal.close()
      choose({
        id: crypto.randomUUID(),
        name: input.value.trim(),
        kind: kind === 'all' ? 'spot' : kind,
        lat,
        lon: lng,
        detail: '地图选点',
      })
    }
  }
  function mapPlace(p, i) {
    if (picking || searchKey) {
      choose({ ...p, anchor: undefined })
      return
    }
    if (planning && i !== undefined) {
      note(i)
      return
    }
    map.focus(p)
    const added = pending.some((x) => x.id === p.id)
    dialog(
      p.name,
      `<small>${esc(p.detail)}</small><button class="primary">${icon(added ? 'Check' : 'Plus')}${planning ? '加入 D' + (day() + 1) : stage === 1 ? '设为抵达站' : stage === 2 ? '设为住宿' : added ? '已选' : '加入首日'}</button>`,
    )
    $('.primary', modal).onclick = () => {
      modal.close()
      if (planning) {
        choose(p)
        return
      }
      if (stage === 0) {
        if (!added) pending.push(p)
        toast('已加入首日 · ' + pending.length + ' 处')
        return
      }
      searchKey = stage === 1 ? 'arrival' : 'hotel0'
      choose(p)
    }
  }
  function finish() {
    if (!draft.split) assign('hotel0', draft.hotels[0] || null)
    const n = count(draft)
    if (trip?.days.slice(n).some((path) => path.some((p) => !p.anchor || p.visited || p.note))) {
      dialog(
        '缩短行程？',
        '<p>超出日期的地点和记录会移到最后一天。</p><button class="primary">合并并保存</button>',
      )
      $('.primary', modal).onclick = () => {
        modal.close()
        commit()
      }
    } else commit()
  }
  function commit() {
    const previous = trip
    trip = build(city, draft, previous)
    const first = trip.days[0]

    first.splice(first[0]?.anchor === 'start' ? 1 : 0, 0, ...pending)
    pending = []
    planning = true
    stage = -1
    map.focus(null)
    save(true)
  }
  function toggleRail() {
    rail = !rail
    lineIndex = -1
    const button = $('[data-act=metro]', root)
    button.classList.toggle('on', rail)
    button.setAttribute('aria-pressed', rail)
    if (rail && !network) toast('正在加载地铁线路')
    if (rail && network && !network.lines.length) {
      toast('暂无地铁线路')
      rail = false
      button.classList.remove('on')
      button.setAttribute('aria-pressed', false)
    }
    displayLines()
    updateMap()
  }
  root.onclick = (e) => {
    const b = e.target.closest('button[data-act]')
    if (!b) return
    const [act, k] = b.dataset.act.split('-'),
      i = Number(k)
    switch (act) {
      case 'home':
        exit()
        break
      case 'trips':
        showTrips()
        break
      case 'theme':
        themePicker()
        break
      case 'metro':
        toggleRail()
        break
      case 'line':
        lineIndex = lineIndex === i ? -1 : i
        displayLines()
        updateMap()
        break
      case 'fit':
        map.fit()
        break
      case 'overview':
        map.focus(null)
        map.overview()
        break
      case 'in':
        map.zoom(1)
        break
      case 'out':
        map.zoom(-1)
        break
      case 'fold':
        folded = !folded
        render()
        if (planning) map.fit()
        else map.overview()
        break
      case 'cancel':
        if (k === 'pin') {
          picking = null
          folded = false
        } else {
          planning = true
          pending = []
        }
        render()
        break
      case 'next':
        if (stage === 2) finish()
        else {
          stage++
          render()
        }
        break
      case 'previous':
        stage--
        render()
        break
      case 'step':
        stage = i
        render()
        break
      case 'edit':
        planning = false
        stage = 0
        draft = structuredClone(trip)
        draft.split = draft.hotels.some((p) => p?.id !== draft.hotels[0]?.id)
        render()
        break
      case 'find':
        searchKey = k
        render()
        break
      case 'split':
        draft.split = !draft.split
        if (!draft.split) assign('hotel0', draft.hotels[0])
        render()
        break
      case 'clear':
        assign(k, null)
        render()
        break
      case 'day':
        trip.day = i
        map.focus(null)
        save(true)
        $('.stops', body).scrollTop = 0
        break
      case 'note':
        note(i)
        break
      case 'visit':
        route()[i].visited = !route()[i].visited
        save()
        break
      case 'leg':
        chooseMode(route()[i - 1], route()[i], segments[i - 1].mode, network, (mode) => {
          route()[i].mode = mode
          route()[i].from = route()[i - 1].id
          save()
        })
        break
    }
  }
  render()
  if (trip) map.fit()
  getPlaces(city)
    .then((rows) => {
      if (!dead) {
        places = rows
        updateMap()
      }
    })
    .catch(() => {})
  getMetro(city).then((data) => {
    if (dead) return
    network = data
    displayLines()
    if (rail && !data.lines.length) {
      rail = false
      toggleRail()
    }
    if (planning && !searchKey && !drag?.constructor.active) render()
    else updateMap()
  })
  return () => {
    dead = true
    $('#toast').hidden = true
    cleanup?.()
    drag?.destroy()
    map.remove()
    root.onclick = null
    root.replaceChildren()
  }
}
