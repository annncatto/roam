import { $, esc, icon } from './ui'
import './home-routes.css'

function trace({ path, dots }) {
  if (!path && !dots.length) return icon('Route', 28)
  const points = dots
    .slice(0, 16)
    .map(([x, y], i) => `<circle cx="${esc(x)}" cy="${esc(y)}" r="${i ? 2 : 3}"/>`)
    .join('')
  return `<svg class="home-trace" viewBox="0 0 80 48" aria-hidden="true">
    <path d="${esc(path)}"/>${points}
  </svg>`
}

// This strip is a window onto the published snapshot only. Unpublished
// trips stay in the library, even when they share a city or ID with a route.
export function homeRoutes(open) {
  const root = $('#homeRoutes')
  const card = $('.home-route', root)
  const next = $('[data-act=next-route]', root)
  let rows = [],
    index = 0,
    checked = 0,
    loading = false
  function show(i) {
    root.hidden = !rows.length
    if (!rows.length) {
      delete card.dataset.issue
      card.removeAttribute('aria-label')
      card.replaceChildren()
      next.replaceChildren()
      return
    }
    index = (i + rows.length) % rows.length
    const route = rows[index]
    const { number, city, author, days, stops, start } = route
    card.dataset.issue = number
    card.setAttribute(
      'aria-label',
      `公开路线，${city}，${days} 天，${stops} 站，作者 ${author}，${start}`,
    )
    card.innerHTML = `${icon('Route', 18)}<span class="route-city">${esc(city)}</span>
      <small>${esc(days)} 天<span> · ${esc(stops)} 站</span></small>
      <span class="route-peek" aria-hidden="true">
        ${trace(route)}
        <span><b>@${esc(author)}</b><time>${esc(start)}</time></span>
      </span>`
    next.hidden = rows.length === 1
    if (!next.hidden) {
      next.innerHTML = `<span>${index + 1}/${rows.length}</span>${icon('ChevronRight', 16)}`
    }
  }
  card.onclick = () => open(rows[index].number)
  next.onclick = () => show(index + 1)
  root.onkeydown = (e) => {
    if (!['ArrowLeft', 'ArrowRight'].includes(e.key) || rows.length < 2) return
    e.preventDefault()
    show(index + (e.key === 'ArrowLeft' ? -1 : 1))
  }
  async function refresh() {
    if (loading || document.hidden || Date.now() - checked < 30000) return
    loading = true
    checked = Date.now()
    try {
      const res = await fetch('./routes/home.json', {
        cache: 'no-cache',
        credentials: 'omit',
        priority: 'low',
      })
      if (!res.ok) return
      const { items } = await res.json()
      if (!Array.isArray(items)) return
      const active = rows[index]?.number
      rows = items.filter(
        (r) =>
          Number.isSafeInteger(r?.number) &&
          r.number > 0 &&
          typeof r.path === 'string' &&
          Array.isArray(r.dots),
      )
      show(
        Math.max(
          0,
          rows.findIndex((r) => r.number === active),
        ),
      )
    } catch {
      // A failed request must never interrupt the globe or city search.
    } finally {
      loading = false
    }
  }
  document.addEventListener('visibilitychange', refresh)
  window.addEventListener('pageshow', refresh)
  refresh()
  return refresh
}
