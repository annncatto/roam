import { searchPlaces } from './places'
import { $, icon, btn, esc } from './ui'
import { symbol } from './city-map'
import './finder.css'

const dayLabel = (i) => 'D' + String(i + 1).padStart(2, '0')
export function scheduleLabel(days, day) {
  if (!days.length) return ''
  const shown = days.slice(0, 2)
  if (days.includes(day) && !shown.includes(day)) shown[1] = day
  const all = days.map(dayLabel).join(' · ')
  return `<em class="place-days" title="${all}" aria-label="${all}">${shown.map(dayLabel).join(' · ')}${days.length > 2 ? ' +' + (days.length - 2) : ''}</em>`
}
export function finder(root, { city, places, kind, select, pin, back, selection, day, change, commit }) {
  const multiple = !!selection
  const footer = multiple
    ? `<footer class="pick-tray" hidden>
    <div class="pick-list" aria-label="已选地点"></div>
    <button data-act="add-places" aria-live="polite"></button>
  </footer>`
    : ''
  root.innerHTML = `<div class="row find">${btn('back', 'ArrowLeft', '返回')}<input type="search" autocomplete="off" placeholder="搜索${{ station: '车站或机场', hotel: '酒店', all: '景点或地点' }[kind]}" maxlength="100">${btn('pin', 'MapPinPlus', '地图选点')}</div><div class="choices"></div>${footer}`
  const field = $('input', root),
    choices = $('.choices', root)
  const tray = $('.pick-tray', root),
    picks = $('.pick-list', root)
  let timeout,
    ctrl,
    list = []
  function order(index) {
    return index < 0 ? icon('Plus', 17) : '<b>' + (index + 1) + '</b>'
  }
  function row(p, i) {
    const days = selection?.days(p) || []
    const added = days.includes(day)
    const index = multiple ? selection.indexOf(p) : -1
    const state = added ? 'disabled' : multiple ? `aria-pressed="${index >= 0}"` : ''
    return `<button class="choice" data-place="${i}" ${state}>${icon(symbol(p), 18)}<span>${esc(p.name)}<small>${esc(p.detail)}</small></span>${scheduleLabel(days, day)}
      <i>${added ? icon('Check', 17) : order(index)}</i></button>`
  }
  function updateSelection(p) {
    if (!selection.toggle(p)) return
    const { items } = selection
    // Keep the result DOM, scroll position, focus and in-flight lookup intact.
    for (const button of choices.querySelectorAll('[data-place]:enabled')) {
      const place = list[button.dataset.place]
      const index = selection.indexOf(place)
      if (index < 0 && button.getAttribute('aria-pressed') === 'false') continue
      const badge = $('i', button)
      if (badge.textContent === String(index + 1)) continue
      button.setAttribute('aria-pressed', index >= 0)
      badge.innerHTML = order(index)
    }
    tray.hidden = !items.length
    picks.innerHTML = items
      .map(
        (q, i) =>
          `<button data-remove="${i}" aria-label="取消选择${esc(q.name)}"><span>${esc(q.name)}</span>${icon('X', 13)}</button>`,
      )
      .join('')
    const add = $('[data-act=add-places]', tray)
    add.innerHTML = `${icon('Check', 17)}加入 ${items.length} 处`
    const added = items.includes(p)
    if (added) picks.scrollLeft = picks.scrollWidth
    change(added ? p : null)
  }
  function draw(rows, loading) {
    list = rows.slice(0, 80)
    choices.innerHTML =
      list.map(row).join('') +
      (loading
        ? '<div class="loading">' + icon('LoaderCircle') + '</div>'
        : !list.length
          ? '<button class="primary" data-act="pin">' + icon('MapPinPlus') + '地图选点</button>'
          : '')
  }
  function stop() {
    clearTimeout(timeout)
    ctrl?.abort()
  }
  function search() {
    stop()
    const q = field.value.trim()
    const found = places.filter(
      (p) =>
        (kind === 'all' || kind === p.kind) &&
        (p.name + ' ' + p.detail).toLowerCase().includes(q.toLowerCase()),
    )
    const includePrevious = (rows) =>
      multiple ? selection.withPrevious(rows, q.normalize('NFKC').toLowerCase()) : rows
    const local = includePrevious(found)
    const remote = q ? !local.some((p) => p.name === q) : !local.length
    draw(local, remote)
    if (!remote) return
    const req = (ctrl = new AbortController())
    timeout = setTimeout(
      async () => {
        const matches = await searchPlaces(city, q, kind, req.signal).catch(() => [])
        if (!req.signal.aborted) draw(matches.length ? includePrevious(matches) : local, false)
      },
      q ? 420 : 0,
    )
  }
  root.onclick = (e) => {
    const b = e.target.closest('button')
    if (!b || b.disabled) return
    if (b.dataset.act === 'pin') pin(field.value.trim())
    else if (b.dataset.act === 'back') back()
    else if (b.dataset.act === 'add-places') commit()
    else if (b.dataset.remove !== undefined) updateSelection(selection.items[b.dataset.remove])
    else if (b.dataset.place !== undefined) select(list[b.dataset.place])
  }
  field.oninput = () => {
    choices.scrollTop = 0
    search()
  }
  field.onkeydown = (e) => {
    if (e.isComposing) return
    if (e.key === 'Enter') {
      e.preventDefault()
      if (multiple && (e.metaKey || e.ctrlKey) && selection.items.length) return commit()
      const first = list.find((p) => !selection?.days(p).includes(day))
      if (first) select(first)
    }
    if (e.key === 'Escape') {
      e.preventDefault()
      back()
    }
  }
  search()
  if (innerWidth > 700) field.focus()
  return {
    stop,
    toggle: updateSelection,
    setPlaces(next) {
      places = next
      if (!field.value) search()
    },
  }
}
