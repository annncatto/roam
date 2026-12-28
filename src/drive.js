import { icon, esc, dialog, modal, $, toast } from './ui'
import { appendFix, lastFix, newTrack } from './track'
import { trackMap } from './track-map'
import { persist } from './storage'
import './drive.css'

const distance = (m) => (m < 1000 ? Math.round(m) + ' m' : (m / 1000).toFixed(1) + ' km')
const time = (t) =>
  new Date(t).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false })
const hasData = (t) => t.segments.length || t.marks.length
const maximumAge = 2000

export function openDrive(root, map, trip) {
  trip.tracks ??= []
  const day = trip.day
  const tracks = () => trip.tracks.filter((t) => t.day === day)
  for (const t of tracks()) if (t.ended == null) t.ended = lastFix(t)?.[2] ?? t.started
  const layer = map.drive(trackMap)
  const panel = document.createElement('section')
  panel.id = 'drive'
  panel.setAttribute('aria-label', '自驾记录')
  panel.innerHTML = `<button data-drive="history" aria-label="沿途记录"><b>D${String(day + 1).padStart(2, '0')}</b><strong></strong></button>
  <button data-drive="follow" aria-label="跟随位置" title="跟随位置">${icon('LocateFixed')}</button>
  <button data-drive="mark" aria-label="标记风景" title="标记风景">${icon('Flag')}<span></span></button>
  <button data-drive="record"></button>`
  root.append(panel)
  root.classList.add('driving')
  const button = (k) => panel.querySelector('[data-drive="' + k + '"]')
  const controller = new AbortController()
  const events = { signal: controller.signal }
  let active = null,
    watch,
    follow = false,
    picking = false,
    dirty = false,
    timer,
    breakLine = false,
    recent = 0,
    notice = ''
  let unavailable = false
  const write = () => {
    clearTimeout(timer)
    timer = null
    if (dirty) dirty = !persist(trip)
  }
  function save(track, immediate = true) {
    if (!trip.tracks.includes(track) && hasData(track)) trip.tracks.push(track)
    dirty = true
    if (immediate) write()
    else timer ??= setTimeout(write, 12000)
  }
  function render() {
    const rows = tracks()
    $('strong', panel).textContent = notice || distance(rows.reduce((n, t) => n + t.meters, 0))
    $('span', button('mark')).textContent = rows.reduce((n, t) => n + t.marks.length, 0) || ''
    const record = button('record')
    record.setAttribute('aria-pressed', !!active)
    record.innerHTML = active ? icon('Square', 15) + '结束' : '<i></i>开始记录'
    button('follow').hidden = !active
    button('follow').setAttribute('aria-pressed', follow)
    button('history').disabled = !rows.length
    button('mark').disabled = !!active && !lastFix(active)
    button('mark').setAttribute('aria-pressed', picking)
    root.classList.toggle('pinning', picking)
  }
  function redraw() {
    layer.show(tracks(), active, edit)
    render()
  }
  function stop() {
    if (watch !== undefined) navigator.geolocation.clearWatch(watch)
    watch = undefined
    if (active) {
      active.ended = Date.now()
      if (hasData(active)) save(active)
    }
    notice = ''
    active = null
    follow = picking = false
  }
  function start() {
    if (!navigator.geolocation || !isSecureContext) return toast('定位不可用，仍可手动标记')
    active = newTrack(day)
    const current = active
    follow = true
    picking = breakLine = unavailable = false
    recent = 0
    notice = '定位中'
    redraw()
    const onError = (error) => {
      if (active !== current) return
      if (error.code === 1) {
        stop()
        redraw()
        toast('未授权定位，仍可手动标记')
      } else {
        notice = '等待定位'
        // A provider switch can report POSITION_UNAVAILABLE just before a fresh fix.
        if (error.code === 2) unavailable = true
        else breakLine = true
        render()
      }
    }
    const position = (fix) => {
      if (active !== current || document.hidden) return
      const first = !lastFix(active)
      const gap = breakLine || (unavailable && Date.now() - recent > maximumAge)
      const result = appendFix(active, fix, gap)
      if (result === 'invalid') return
      if (result === 'inaccurate') {
        if (!notice || first) {
          notice = '信号弱'
          render()
        }
        return
      }
      recent = Date.now()
      unavailable = false
      if (notice) {
        notice = ''
        render()
      }
      if (result !== 'accepted') return
      breakLine = false
      layer.update(active, follow)
      save(active, first)
      $('strong', panel).textContent = distance(tracks().reduce((n, t) => n + t.meters, 0))
      if (first) render()
    }
    try {
      watch = navigator.geolocation.watchPosition(position, onError, {
        enableHighAccuracy: true,
        maximumAge,
        timeout: 18000,
      })
    } catch {
      onError({ code: 1 })
    }
  }
  function edit(track, mark, fresh = false) {
    dialog(
      '风景点 · ' + time(mark.at),
      `<div class="drive-note">
      <input name="name" aria-label="名称" placeholder="名称" maxlength="90" value="${esc(mark.name)}">
      <textarea aria-label="记录" placeholder="记录" maxlength="2000">${esc(mark.note)}</textarea>
      <div class="row actions">${fresh ? '' : '<button aria-label="移除标记" class="remove">' + icon('Trash2') + '</button>'}<button class="primary">保存</button></div>
    </div>`,
    )
    $('.drive-note .primary', modal).onclick = () => {
      mark.name = $('[name=name]', modal).value.trim() || '风景点'
      mark.note = $('textarea', modal).value.trim()
      if (fresh) track.marks.push(mark)
      save(track)
      modal.close()
      redraw()
    }
    if (!fresh)
      $('.drive-note .remove', modal).onclick = () => {
        track.marks.splice(track.marks.indexOf(mark), 1)
        if (track !== active && !hasData(track)) trip.tracks.splice(trip.tracks.indexOf(track), 1)
        save(track)
        modal.close()
        redraw()
        toast('已移除标记', () => {
          track.marks.push(mark)
          save(track)
          redraw()
        })
      }
  }
  function markHere(lat, lon, manual) {
    const track = manual ? newTrack(day) : active
    const index = tracks().reduce((n, t) => n + t.marks.length, 0) + 1
    const mark = { lat, lon, at: Date.now(), name: '风景 ' + String(index).padStart(2, '0'), note: '' }
    if (manual) {
      track.ended = mark.at
      edit(track, mark, true)
    } else {
      track.marks.push(mark)
      save(track)
      layer.update(track)
      if (!dirty) toast('已标记 · ' + mark.name)
    }
    render()
  }
  function history() {
    const rows = tracks()
    dialog(
      '沿途记录',
      rows
        .map(
          (t, i) => `<div class="drive-entry">
       <div class="row"><b>${time(t.started)} · ${distance(t.meters)}</b>
       ${t === active ? '' : '<button data-delete="' + i + '" aria-label="删除记录">' + icon('Trash2', 17) + '</button>'}</div>
       ${t.marks.map((m, j) => '<button class="choice" data-pin="' + i + ',' + j + '">' + icon('Flag', 16) + esc(m.name) + '<small>' + time(m.at) + '</small></button>').join('')}
     </div>`,
        )
        .join(''),
    )
    for (const b of modal.querySelectorAll('[data-pin]'))
      b.onclick = () => {
        const [i, j] = b.dataset.pin.split(',')
        modal.close()
        edit(rows[i], rows[i].marks[j])
      }
    for (const b of modal.querySelectorAll('[data-delete]'))
      b.onclick = () => {
        const t = rows[b.dataset.delete]
        modal.close()
        dialog('删除这段记录及标记？', '<button class="primary">删除</button>')
        $('.primary', modal).onclick = () => {
          trip.tracks.splice(trip.tracks.indexOf(t), 1)
          dirty = true
          write()
          modal.close()
          redraw()
        }
      }
  }
  panel.onclick = (e) => {
    switch (e.target.closest('button')?.dataset.drive) {
      case 'record':
        if (!active) return start()
        stop()
        redraw()
        layer.fit()
        break
      case 'mark':
        if (active) {
          if (!lastFix(active) || Date.now() - recent > 30000 || notice) return toast('等待新的定位')
          markHere(...lastFix(active).slice(0, 2), false)
        } else {
          picking = !picking
          render()
          if (picking) toast('点地图标记')
        }
        break
      case 'follow':
        follow = !follow
        if (follow) layer.update(active, true)
        render()
        break
      case 'history':
        history()
        break
    }
  }
  const unfollow = () => {
    if (follow) {
      follow = false
      render()
    }
  }
  const hide = () => {
    if (active) breakLine = true
    write()
  }
  window.addEventListener('pagehide', hide, events)
  document.addEventListener(
    'visibilitychange',
    () => {
      if (document.hidden) hide()
      else if (active) {
        notice = '等待定位'
        render()
      }
    },
    events,
  )
  redraw()
  if (tracks().length) layer.fit()
  else map.overview()
  return {
    point({ lat, lng }) {
      if (!picking) return
      picking = false
      markHere(lat, lng, true)
    },
    unfollow,
    fit() {
      unfollow()
      if (tracks().length) layer.fit()
      else map.overview()
    },
    destroy() {
      controller.abort()
      stop()
      write()
      layer.clear()
      panel.remove()
      root.classList.remove('driving', 'pinning')
    },
  }
}
