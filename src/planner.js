import Sortable from 'sortablejs'
import { createMap } from './city-map'
import { getPlaces } from './places'
import { encodePath } from './leg-path'
import { getMetro, streetEstimate } from './transit'
import { initial, build, count, legs, legBetween, setLeg, advance, short } from './itinerary'
import { setupHTML } from './setup'
import { bindCalendar } from './calendar'
import { dayHTML, editStop, chooseEndpoint, refreshLeg } from './day'
import { finder, scheduleLabel } from './finder'
import { placeSelection, insertPlaces } from './place-selection'
import { persist } from './storage'
import { assignStation, bindDepartures, watchDepartures } from './departure'
import { $, btn, esc, icon, modal, dialog, toast } from './ui'
import { themePicker } from './theme'
import './planner.css'
import { cardMotion } from './card-motion'
import { localSky } from './forecast'
import './deck.css'

export function openPlanner(city, trip, exit, showTrips, outline) {
  const root = $('#planner')
  root.innerHTML = `<div id="map"></div>
 <div class="citybar">${btn('home', 'ArrowLeft', '返回首页', 'capsule')}<button data-act="overview" class="capsule city-name">${esc(city.name)}${icon('LocateFixed', 18)}</button></div>
 <div class="top-right">${btn('drive', 'Flag', '沿途记录', 'capsule')}${btn('metro', 'TrainFront', '地铁线路', 'capsule')}${btn('theme', 'Layers', '地图样式', 'capsule')}${btn('trips', 'Luggage', '我的旅行', 'capsule')}</div>
 <div id="lines" hidden></div>
 <section id="card" class="paper"><div id="body"></div>${btn('fold', 'ChevronUp', '收起', 'round fold')}</section>
 <button id="openCard" data-act="fold" class="capsule" hidden></button>
 <button id="cancelPin" data-act="cancel-pin" class="capsule" hidden>点地图选位置 ${icon('X', 17)}</button>
 <div class="tools">${btn('fit', 'Maximize', '全览路线', 'capsule')}<div class="capsule zoom">${btn('in', 'Plus', '放大', '')}${btn('out', 'Minus', '缩小', '')}</div></div>`
  const card = $('#card'),
    body = $('#body'),
    chip = $('#openCard'),
    cancelPin = $('#cancelPin')
  let drive,
    historyView,
    loadingDrive = false,
    stopWatching
  let draftId
  const motion = cardMotion(card)
  const sky = localSky(card, city)
  const map = createMap(
    city,
    mapPlace,
    mapClick,
    () => {
      if (drive) return
      followCard = false
      if (planning && !folded && !searchKey && !picking) setFolded(true)
    },
    rememberRoad,
  )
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
    search,
    selection,
    drag,
    segments = [],
    pending = []
  let tracing = false
  let lineIndex = -1,
    pair = null
  const lineBar = $('#lines')
  function displayLines() {
    lineBar.hidden = !rail || !network?.lines.length
    if (lineBar.hidden) return
    const picker =
      '<button class="line-picker" data-act="lines">' +
      esc(network.lines[lineIndex]?.name || '全部线路') +
      icon('ChevronDown', 14) +
      '</button>'
    lineBar.innerHTML =
      picker +
      network.lines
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
  const hotelIndex = (k) => Number(k.slice(5))
  function updateMap() {
    if (drive) return
    const preview = planning
      ? route()
      : [draft.arrival, ...new Set(draft.hotels), draft.departure].filter(Boolean)
    const selected = network?.lines[lineIndex]
    const overlay = selected
      ? {
          selected: true,
          lines: [selected],
          stations: network.stations
            .filter((s) => s.lines.includes(selected.id))
            .map((s) => ({ ...s, lines: [selected.id] })),
        }
      : network
    const trace = tracing && planning && !searchKey
    root.classList.toggle('tracing', trace)
    root.classList.toggle('pair', !!pair)
    // These states await a choice. Panning, hovering and folding do not change that choice.
    const selecting = !!(pair || searchKey || !planning)
    root.classList.toggle('selecting', selecting)
    map.show({
      points: picking ? [] : places,
      quiet: planning && !searchKey,
      queued: picking ? [] : selection?.items,
      path: preview,
      segments,
      rail: overlay,
      visible: rail,
      selection: pair,
      trace,
      selecting,
    })
  }
  let followCard = false,
    listScroll = 0
  function setFolded(value, follow = false) {
    folded = value
    map.setFolded(value, follow)
    card.hidden = folded
    chip.hidden = !folded || !!picking
    cancelPin.hidden = !picking
    if (selection) {
      const label = selection.items.length ? '已选 ' + selection.items.length + ' 处' : '添加地点'
      chip.innerHTML = icon('MapPinPlus', 16) + label + icon('ChevronDown', 16)
      chip.setAttribute('aria-label', '展开地点搜索，' + label)
      return
    }
    chip.innerHTML =
      (planning
        ? `<b>D${String(day() + 1).padStart(2, '0')}</b><time>${short(advance(trip.start, day()))}</time>${icon('Route', 16)}${route().length} 站`
        : icon('CalendarDays', 16) + '行程设置') + icon('ChevronDown', 16)
    chip.setAttribute(
      'aria-label',
      planning ? `展开行程，第${day() + 1}天，${route().length}站` : '展开行程设置',
    )
  }
  function render() {
    if (drive) return
    const driveButton = $('[data-act=drive]', root)
    driveButton.hidden = !!(
      searchKey ||
      picking ||
      !planning ||
      !trip?.tracks?.some((t) => t.day === day())
    )
    search?.stop()
    search = null
    drag?.destroy()
    drag = null
    setFolded(folded)
    segments = legs(route(), network)
    if (pair) {
      const { start, end, preview } = pair
      pair.leg = preview ? legBetween(route()[start], route()[end], network, preview) : segments[start]
      pair.straight = pair.leg.road === false
    }
    updateMap()
    if (folded) return
    body.onclick = null
    const list = $('.stops', body)
    if (list) listScroll = list.scrollTop
    const nextView = searchKey
      ? 'search'
      : !planning
        ? 'step' + stage
        : pair
          ? 'pair' + pair.start + '-' + pair.end
          : (tracing ? 'trace' : 'day') + day()
    motion.switchTo(nextView)
    if (searchKey) {
      const kind = searchKey === 'spot' ? 'all' : searchKey.startsWith('hotel') ? 'hotel' : 'station'
      search = finder(body, {
        city,
        places,
        kind,
        select: choose,
        selection,
        day: day(),
        pin(name) {
          picking = { name, kind }
          setFolded(true)
          updateMap()
        },
        change(added) {
          map.setQueued(selection.items)
          if (folded) setFolded(true)
          if (added) map.include(added)
        },
        commit() {
          if (selection.items.length) addPlaces(selection.items)
        },
        back: cancelSearch,
      })
    } else if (!planning) {
      body.innerHTML = setupHTML(draft, stage, !!trip)
      sky.update()
      if (stage === 0)
        bindCalendar(body, draft, () => {
          saveDraft()
          render()
        })
      if (stage === 1) bindDepartures(body, draft)
    } else {
      body.innerHTML = dayHTML(trip, route(), segments, pair, network, tracing)
      sky.update()
      const days = $('.days', body),
        active = $('.active', days)
      days.scrollLeft = active.offsetLeft - days.offsetLeft - (days.clientWidth - active.offsetWidth) / 2
      const stops = $('.stops', body)
      if (!stops) return
      stops.scrollTop = listScroll
      drag = new Sortable(stops, {
        handle: '.drag',
        animation: 160,
        ghostClass: 'ghost',
        onEnd: (e) => move(e.oldIndex, e.newIndex),
      })
    }
  }
  function save() {
    persist(trip)
    render()
  }
  function move(from, to) {
    if (from === to) return
    pair = null
    const path = route()
    path.splice(to, 0, path.splice(from, 1)[0])
    save()
  }
  function remove(i) {
    pair = null
    const path = route(),
      [removed] = path.splice(i, 1)
    save()
    toast('已移除 ' + removed.name, () => {
      if (dead || !trip.days.includes(path)) return
      pair = null
      path.splice(i, 0, removed)
      save()
    })
  }
  function note(i) {
    clearLeg()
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
    } else assignStation(draft, key, p)
    saveDraft()
  }
  function closeSearch() {
    searchKey = selection = picking = null
    folded = false
    map.focus(null)
  }
  function cancelSearch() {
    closeSearch()
    render()
  }
  function resumeSearch() {
    picking = null
    setFolded(false)
    updateMap()
  }
  function addPlaces(items) {
    const path = route()
    const last = insertPlaces(path, items)
    closeSearch()
    if (last < 0) {
      render()
      toast('已在今天的路线里')
      return
    }
    save()
    map.include(path[last])
    $('.stop:nth-child(' + (last + 1) + ')', body)?.scrollIntoView({ block: 'nearest' })
  }
  function choose(p) {
    if (selection) {
      if (picking) resumeSearch()
      search.toggle(p)
      return
    }
    if (planning) return addPlaces([p])
    const key = searchKey
    closeSearch()
    assign(key, p)
    render()
    map.focus(p)
  }
  function mapClick({ lat, lng }) {
    if (drive) return drive.point({ lat, lng })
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
      if (selection && i !== undefined) return
      choose(selection ? p : { ...p, anchor: undefined })
      return
    }
    if (planning && i !== undefined) {
      note(i)
      return
    }
    map.focus(p)
    const added = pending.some((x) => x.id === p.id)
    const earlier = planning ? scheduleLabel(placeSelection(trip).days(p), day()) : ''
    dialog(
      p.name,
      `<small>${esc(p.detail)}</small> ${earlier}<button class="primary">${icon(added ? 'Check' : 'Plus')}${planning ? '加入 D' + String(day() + 1).padStart(2, '0') : stage === 1 ? '设为抵达站' : stage === 2 ? '设为住宿' : added ? '已选' : '加入首日'}</button>`,
    )
    $('.primary', modal).onclick = () => {
      modal.close()
      if (planning) {
        choose(p)
        return
      }
      if (stage === 0) {
        if (!added) pending.push(p)
        if (saveDraft()) toast('已加入首日 · ' + pending.length + ' 处')
        return
      }
      searchKey = stage === 1 ? 'arrival' : 'hotel0'
      choose(p)
    }
  }
  function finish() {
    if (!draft.split) assign('hotel0', draft.hotels[0] || null)
    const n = count(draft)
    if (
      trip?.tracks?.some((t) => t.day >= n) ||
      trip?.days.slice(n).some((path) => path.some((p) => !p.anchor || p.visited || p.note))
    ) {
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
  function makeTrip() {
    const data = build(city, draft, trip)
    if (!trip && draftId) data.id = draftId
    const first = data.days[0]
    first.splice(first[0]?.anchor === 'start' ? 1 : 0, 0, ...pending)
    return data
  }
  // A marked place is useful even before the optional station and hotel steps.
  function saveDraft() {
    if (
      trip ||
      (!draftId && !pending.length && !draft.arrival && !draft.departure && !draft.hotels.some(Boolean))
    )
      return
    const data = makeTrip()
    draftId = data.id
    return persist(data)
  }
  body.addEventListener('change', saveDraft)
  function commit(data = makeTrip()) {
    stopWatching?.()
    trip = data
    pending = []
    planning = true
    stage = -1
    map.focus(null)
    save()
    stopWatching = watchDepartures(trip, toast, persist)
  }
  async function startDrive() {
    if (drive || loadingDrive || picking || searchKey || !planning) return
    loadingDrive = true
    try {
      const { openDrive } = await import('./drive')
      if (dead || picking || searchKey || !planning) return
      historyView = map.snapshot()
      drive = openDrive(root, map, trip)
      const back = $('[data-act=home]', root)
      back.title = back.ariaLabel = '返回行程'
    } catch (error) {
      console.error(error)
      toast('沿途记录加载失败')
    } finally {
      loadingDrive = false
    }
  }
  function leaveDrive() {
    drive.destroy()
    drive = null
    const back = $('[data-act=home]', root)
    back.title = back.ariaLabel = '返回首页'
    render()
    map.restore(historyView)
    historyView = null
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
  function clearLeg() {
    if (!pair) return
    pair = null
    render()
  }
  function exitLeg() {
    if (!pair) return
    const { origin, index } = pair
    clearLeg()
    map.restore(origin)
    if (!folded) {
      const leg = $('[data-act="leg-' + index + '"]', body)
      leg?.focus({ preventScroll: true })
      leg?.closest('.stop')?.scrollIntoView({ block: 'nearest' })
    }
  }
  // Changing endpoints can preview any directed pair without adding a shortcut
  // to the day's ordered stops or changing its totals.
  function showLeg(start, end = start + 1) {
    const origin = pair?.origin || map.snapshot()
    const index = end === start + 1 ? end : (pair?.index ?? start + 1)
    pair = { start, end, origin, index, preview: end !== start + 1 ? {} : null }
    map.focus(null)
    render()
    $('[data-act=back]', body)?.focus({ preventScroll: true })
    map.fitLeg()
  }
  function selectMode(mode) {
    if (!pair) return
    const { start, end, leg, preview } = pair
    const followRoad = leg.mode !== mode || !leg.road
    setLeg(route()[start], preview || route()[end], mode, followRoad)
    if (!preview) persist(trip)
    render()
    $('[data-mode="' + mode + '"]', body)?.focus({ preventScroll: true })
  }
  function rememberRoad(leg, start, end, path) {
    if (!planning || dead) return
    Object.assign(leg, streetEstimate(path, leg.mode))
    const choice = pair?.preview || route()[end]
    if (leg.road && choice.mode === leg.mode) {
      const encoded = encodePath(path)
      if (encoded && choice.roadPath !== encoded) {
        choice.roadPath = encoded
        if (!pair?.preview) persist(trip)
      }
    }
    // The worker can deliver a match after the card has changed or been closed.
    queueMicrotask(() => {
      if (
        dead ||
        folded ||
        drive ||
        !planning ||
        searchKey ||
        tracing ||
        (pair?.leg || segments[start]) !== leg
      )
        return
      refreshLeg(body, route(), segments, pair, start)
    })
  }
  function onKey(e) {
    if (drive) {
      if (e.key === 'Escape' && !modal.open) leaveDrive()
      return
    }
    if (modal.open || e.defaultPrevented) return
    if (e.key === 'Escape' && picking) return resumeSearch()
    if (e.key === 'Escape' && searchKey && !folded) return cancelSearch()
    if (folded || !planning || searchKey || !pair) return
    if (e.key === 'Escape') return exitLeg()
    if (e.altKey || e.metaKey || e.ctrlKey || e.shiftKey || !['ArrowLeft', 'ArrowRight'].includes(e.key))
      return
    e.preventDefault()
    e.stopPropagation()
    if (pair.preview) return
    const next = pair.start + (e.key === 'ArrowLeft' ? -1 : 1)
    if (next >= 0 && next < segments.length) showLeg(next)
  }
  document.addEventListener('keydown', onKey)
  function previewStop(event) {
    if (pair || event.pointerType === 'touch') return
    const mapPin = event.target.closest('.map-anchor[data-stops]')
    const source = mapPin || event.target.closest('.stop-line')
    if (!source || source.contains(event.relatedTarget)) return
    const row = mapPin
      ? body.querySelector('[data-stop="' + mapPin.dataset.stops.split(' ')[0] + '"]')
      : source
    if (!row) return
    const marker = mapPin || root.querySelector('[data-stops~="' + row.dataset.stop + '"]')
    if (!marker) return
    const on = event.type === 'pointerover' || event.type === 'focusin'
    marker.classList.toggle('linked', on)
    row.classList.toggle('linked', on)
  }
  const previewEvents = ['pointerover', 'pointerout', 'focusin', 'focusout']
  previewEvents.forEach((type) => root.addEventListener(type, previewStop))
  root.onclick = (e) => {
    const b = e.target.closest('button[data-act]')
    if (!b) return
    const [act, k] = b.dataset.act.split('-'),
      i = Number(k)
    if (drive) {
      if (act === 'home') leaveDrive()
      if (act === 'fit' || act === 'overview') drive.fit()
      if (act === 'in' || act === 'out') map.zoom(act === 'in' ? 1 : -1)
      return
    }
    switch (act) {
      case 'drive':
        startDrive()
        break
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
        clearLeg()
        toggleRail()
        break
      case 'lines':
        dialog(
          '地铁线路',
          [null, ...network.lines]
            .map(
              (line, index) =>
                `<button class="choice" data-rail="${index - 1}"><span>${esc(line?.name || '全部线路')}</span>${lineIndex === index - 1 ? icon('Check') : ''}</button>`,
            )
            .join(''),
        )
        modal.querySelectorAll('[data-rail]').forEach(
          (option) =>
            (option.onclick = () => {
              lineIndex = Number(option.dataset.rail)
              modal.close()
              displayLines()
              updateMap()
            }),
        )
        break
      case 'line':
        lineIndex = lineIndex === i ? -1 : i
        displayLines()
        updateMap()
        break
      case 'fit':
        clearLeg()
        map.fit()
        break
      case 'overview':
        clearLeg()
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
        if (folded) {
          setFolded(false, followCard)
          followCard = false
          if (!searchKey || !search) render()
          $('.fold', card).focus({ preventScroll: true })
        } else {
          followCard = true
          setFolded(true, true)
          chip.focus({ preventScroll: true })
        }
        break
      case 'cancel':
        if (k === 'pin') return resumeSearch()
        planning = true
        pending = []
        render()
        break
      case 'next':
        if (stage === 0) map.leaveOverview()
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
        if (stage === 0 && i > 0) map.leaveOverview()
        stage = i
        render()
        break
      case 'view':
        tracing = !tracing
        pair = null
        if (tracing && rail) toggleRail()
        map.focus(null)
        render()
        map.fit()
        break
      case 'edit':
        tracing = false
        pair = null
        planning = false
        stage = 0
        draft = structuredClone(trip)
        draft.split = draft.hotels.some((p) => p?.id !== draft.hotels[0]?.id)
        render()
        break
      case 'find':
        pair = null
        searchKey = k
        selection = k === 'spot' ? placeSelection(trip) : null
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
        pair = null
        trip.day = i
        map.focus(null)
        save()
        if (route().length) map.include(route()[0])
        if (!tracing) $('.stops', body).scrollTop = 0
        break
      case 'note':
        note(i)
        break
      case 'visit':
        route()[i].visited = !route()[i].visited
        save()
        motion.stamp(i)
        break
      case 'leg':
        showLeg(i - 1)
        break
      case 'endpoint':
        if (pair) chooseEndpoint(route(), pair, i === pair.start, showLeg)
        break
      case 'back':
        exitLeg()
        break
      case 'mode':
        selectMode(k)
        break
    }
  }
  render()
  outline.then((border) => {
    if (!dead && border) map.outline(border, !trip && stage === 0)
  })
  if (trip) {
    map.fit()
    stopWatching = watchDepartures(trip, toast, persist)
  }
  getPlaces(city)
    .then((rows) => {
      if (!dead) {
        places = rows
        search?.setPlaces(rows)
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
    stopWatching?.()
    drive?.destroy()
    motion.remove()
    sky.remove()
    document.removeEventListener('keydown', onKey)
    $('#toast').hidden = true
    search?.stop()
    drag?.destroy()
    map.remove()
    root.onclick = null
    previewEvents.forEach((type) => root.removeEventListener(type, previewStop))
    root.classList.remove('tracing', 'pair', 'selecting')
    root.replaceChildren()
  }
}
