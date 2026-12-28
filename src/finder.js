import { searchPlaces } from './places'
import { $, icon, btn, esc } from './ui'
import { symbol } from './city-map'
export function finder(root, city, places, kind, select, pin, back) {
  root.innerHTML = `<div class="row find">${btn('back', 'ArrowLeft', '返回')}<input type="search" autocomplete="off" placeholder="搜索${{ station: '车站或机场', hotel: '酒店', all: '景点或地点' }[kind]}" maxlength="100">${btn('pin', 'MapPinPlus', '地图选点')}</div><div class="choices"></div>`
  const field = $('input', root),
    choices = $('.choices', root)
  let timeout,
    ctrl,
    list = []
  const draw = (rows, loading) => {
    list = rows
    choices.innerHTML =
      rows
        .slice(0, 80)
        .map(
          (p, i) =>
            `<button class="choice" data-place="${i}">${icon(symbol(p), 18)}<span>${esc(p.name)}<small>${esc(p.detail)}</small></span>${icon('Plus', 17)}</button>`,
        )
        .join('') +
      (loading
        ? '<div class="loading">' + icon('LoaderCircle') + '</div>'
        : !rows.length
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
    const remote = !!q || !found.length
    draw(found, remote)
    if (!remote) return
    const req = (ctrl = new AbortController())
    timeout = setTimeout(
      async () => {
        const matches = await searchPlaces(city, q, kind, req.signal).catch(() => [])
        if (!req.signal.aborted) draw(matches.length ? matches : found, false)
      },
      q ? 420 : 0,
    )
  }
  root.onclick = (e) => {
    const b = e.target.closest('button')
    if (!b) return
    stop()
    if (b.dataset.act === 'pin') pin(field.value.trim())
    if (b.dataset.act === 'back') back()
    if (b.dataset.place) select(list[b.dataset.place])
  }
  field.oninput = search
  field.onkeydown = (e) => {
    if (e.key === 'Enter' && list.length && !e.isComposing) select(list[0])
    if (e.key === 'Escape') back()
  }
  search()
  if (innerWidth > 700) field.focus()
  return stop
}
