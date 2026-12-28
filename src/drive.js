import { icon, esc, dialog, modal, $, toast } from './ui'
import { newTrack } from './track'
import { trackMap } from './track-map'
import { persist } from './storage'
import './drive.css'

const distance = (m) => (m < 1000 ? Math.round(m) + ' m' : (m / 1000).toFixed(1) + ' km')
const time = (t) =>
  new Date(t).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false })

// Old trips can contain interrupted recordings. Viewing them never edits their
// timestamps, samples or distances. New annotations get separate marker-only rows.
export function openDrive(root, map, trip) {
  const day = trip.day
  const tracks = () => trip.tracks.filter((t) => t.day === day)
  const layer = map.drive(trackMap)
  const panel = document.createElement('section')
  panel.id = 'drive'
  panel.setAttribute('aria-label', '历史轨迹')
  panel.innerHTML = `<button data-drive="history" aria-label="沿途记录"><b>D${String(day + 1).padStart(2, '0')}</b><strong></strong>${icon('ChevronUp', 16)}</button>
    <button data-drive="mark"></button>`
  root.append(panel)
  root.classList.add('driving')
  const add = $('[data-drive=mark]', panel)
  const history = $('[data-drive=history]', panel)
  let picking = false

  function pick(value) {
    picking = value
    root.classList.toggle('pinning', picking)
    add.setAttribute('aria-pressed', picking)
    add.innerHTML = picking ? icon('X', 17) + '取消标记' : icon('Flag', 17) + '添加标记'
  }
  function draw() {
    const rows = tracks()
    const meters = rows.reduce((n, t) => n + t.meters, 0)
    const count = rows.reduce((n, t) => n + t.marks.length, 0)
    $('strong', panel).textContent = meters ? distance(meters) : count + ' 个标记'
    history.disabled = !rows.length
    layer.show(rows, edit)
  }
  function save() {
    modal.close()
    draw()
    return persist(trip)
  }
  function edit(track, mark, fresh = false) {
    pick(false)
    dialog(
      fresh ? '添加标记' : '沿途标记 · ' + time(mark.at),
      `<div class="drive-note">
        <input name="name" aria-label="名称" placeholder="名称" maxlength="90" value="${esc(mark.name)}">
        <textarea aria-label="记录" placeholder="记录" maxlength="2000">${esc(mark.note)}</textarea>
        <div class="row actions">${fresh ? '' : '<button aria-label="移除标记" class="remove">' + icon('Trash2') + '</button>'}<button class="primary">保存</button></div>
      </div>`,
    )
    $('.drive-note .primary', modal).onclick = () => {
      mark.name = $('[name=name]', modal).value.trim() || '风景点'
      mark.note = $('textarea', modal).value.trim()
      if (fresh) {
        track.marks.push(mark)
        trip.tracks.push(track)
      }
      save()
    }
    if (fresh) return
    $('.drive-note .remove', modal).onclick = () => {
      const i = trip.tracks.indexOf(track)
      const j = track.marks.indexOf(mark)
      track.marks.splice(j, 1)
      const empty = !track.segments.length && !track.marks.length
      if (empty) trip.tracks.splice(i, 1)
      if (save())
        toast('已移除标记', () => {
          if (!panel.isConnected) return
          if (empty) trip.tracks.splice(i, 0, track)
          track.marks.splice(j, 0, mark)
          save()
        })
    }
  }
  history.onclick = () => {
    pick(false)
    const rows = tracks()
    dialog(
      '沿途记录',
      rows
        .map(
          (t, i) => `<div class="drive-entry">
            <div class="row"><b>${time(t.started)} · ${t.segments.length ? distance(t.meters) : '手动标记'}</b>
            <button data-delete="${i}" aria-label="删除记录">${icon('Trash2', 17)}</button></div>
            ${t.marks.map((m, j) => '<button class="choice" data-pin="' + i + ',' + j + '">' + icon('Flag', 16) + esc(m.name) + '<small>' + time(m.at) + '</small></button>').join('')}
          </div>`,
        )
        .join(''),
    )
    for (const b of modal.querySelectorAll('[data-pin]'))
      b.onclick = () => {
        const [i, j] = b.dataset.pin.split(',')
        edit(rows[i], rows[i].marks[j])
      }
    for (const b of modal.querySelectorAll('[data-delete]'))
      b.onclick = () => {
        const t = rows[b.dataset.delete]
        dialog(
          t.segments.length ? '删除这段记录及标记？' : '删除手动标记？',
          '<button class="primary">删除</button>',
        )
        $('.primary', modal).onclick = () => {
          trip.tracks.splice(trip.tracks.indexOf(t), 1)
          save()
        }
      }
  }
  add.onclick = () => {
    pick(!picking)
    if (picking) toast('点地图标记')
  }
  function fit() {
    if (tracks().length) layer.fit()
    else map.overview()
  }
  pick(false)
  draw()
  fit()
  return {
    point({ lat, lng }) {
      if (!picking) return
      const at = Date.now()
      const lon = ((((lng + 180) % 360) + 360) % 360) - 180
      const track = { ...newTrack(day, at), ended: at }
      edit(track, { lat, lon, at, name: '', note: '' }, true)
    },
    fit,
    destroy() {
      layer.clear()
      panel.remove()
      root.classList.remove('driving', 'pinning')
    },
  }
}
