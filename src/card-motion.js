// Scope every animation to the active interaction. Nothing runs while the map rests.
export function cardMotion(card) {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  const phone = matchMedia('(max-width:700px)')
  const controller = new AbortController()
  const options = { signal: controller.signal }
  const animate = (node, frames, duration) => {
    if (!node || reduced.matches) return
    node.animate(frames, { duration, easing: 'cubic-bezier(.16,1,.3,1)' })
  }
  const reveal = (node, dir = 1) => {
    if (!node) return
    animate(
      node,
      [
        { translate: dir * 21 + 'px 0', opacity: 0.45 },
        { translate: '0 0', opacity: 1 },
      ],
      190,
    )
    animate(
      node.querySelector('.burn'),
      [{ transform: 'translateX(210px)' }, { transform: 'translateX(0)' }],
      285,
    )
  }
  let view,
    gesture,
    offsetX = 0,
    offsetY = 0
  const body = card.querySelector('#body')
  const fold = card.querySelector('.fold')
  function move(x, y) {
    const rect = card.getBoundingClientRect()
    const cap = (v, min, max) => Math.max(min, Math.min(max, v))
    offsetX = cap(x, offsetX - rect.left + 8, offsetX + innerWidth - rect.right - 8)
    offsetY = cap(y, offsetY - rect.top + 8, offsetY + innerHeight - rect.bottom - 8)
    card.style.translate = offsetX + 'px ' + offsetY + 'px'
  }
  addEventListener(
    'resize',
    () => {
      gesture = null
      offsetX = offsetY = 0
      card.style.translate = ''
    },
    options,
  )
  const observer = new ResizeObserver(() => {
    if (!phone.matches && !card.hidden && (offsetX || offsetY)) move(offsetX, offsetY)
  })
  observer.observe(card)
  card.addEventListener(
    'wheel',
    (e) => {
      const days = e.target.closest('.days')
      if (
        !days ||
        e.ctrlKey ||
        e.shiftKey ||
        Math.abs(e.deltaX) >= Math.abs(e.deltaY) ||
        days.scrollWidth <= days.clientWidth
      )
        return
      days.scrollLeft += e.deltaY * (e.deltaMode === 1 ? 16 : 1)
      e.preventDefault()
    },
    options,
  )
  card.addEventListener(
    'pointerdown',
    (e) => {
      if (!e.isPrimary || e.button !== 0 || !e.target.closest('.deck-head')) return
      const tab = e.target.closest('.days button')
      if (!tab && e.target.closest('button,input,select')) return
      gesture = { id: e.pointerId, x: e.clientX, y: e.clientY, offsetX, offsetY }
      // Keep taps on the date. A drag transfers the release to the card instead.
      const target = tab || card
      target.setPointerCapture(e.pointerId)
    },
    options,
  )
  card.addEventListener(
    'pointermove',
    (e) => {
      if (e.pointerId !== gesture?.id) return
      const dx = e.clientX - gesture.x,
        dy = e.clientY - gesture.y
      if (!gesture.dragging) {
        if (Math.hypot(dx, dy) < 6) return
        if (phone.matches && Math.abs(dx) > Math.abs(dy)) return
        gesture.dragging = true
        card.setPointerCapture(e.pointerId)
      }
      if (!phone.matches) move(gesture.offsetX + dx, gesture.offsetY + dy)
    },
    options,
  )
  card.addEventListener(
    'pointerup',
    (e) => {
      if (e.pointerId !== gesture?.id) return
      const dy = e.clientY - gesture.y
      if (phone.matches && dy > 35 && dy > Math.abs(e.clientX - gesture.x)) fold.click()
      gesture = null
    },
    options,
  )
  card.addEventListener(
    'pointercancel',
    (e) => {
      if (e.pointerId === gesture?.id) gesture = null
    },
    options,
  )
  return {
    switchTo(key) {
      if (key === view) return
      const previous = view
      view = key
      card.dataset.view = key
      if (!previous) return
      const dir = key.localeCompare(previous, undefined, { numeric: true }) < 0 ? -1 : 1
      // Wait for the new day's DOM so the departing selection cannot be reanimated.
      queueMicrotask(() => {
        if (key !== view) return
        reveal(body.querySelector('.target,.cal-fields'), dir)
        const content = body.querySelector('.setup-body,.stops,.stats,.choices,.pair-card')
        animate(
          content,
          [
            { transform: 'translateX(' + dir * 14 + 'px)', opacity: 0.35 },
            { transform: 'none', opacity: 1 },
          ],
          235,
        )
        animate(
          body.querySelector('.days .active b,.deck-title b'),
          [{ transform: 'translateY(-7px) scale(.9)' }, { transform: 'none' }],
          250,
        )
      })
    },
    stamp(i) {
      const seq = card.querySelector('[data-act="visit-' + i + '"]')
      const marker = document.querySelector('[data-stops~="' + i + '"] b')
      const next = card.querySelector('.stop-line[aria-current="step"]')
      animate(card.querySelector('.day-count b'), [{ translate: '0 4px' }, { translate: '0' }], 220)
      // A later stop checked out of order must not move the list back to the beginning.
      if (next && Number(next.dataset.stop) >= i) {
        next.scrollIntoView({ block: 'nearest', behavior: reduced.matches ? 'instant' : 'smooth' })
        reveal(next)
      }
      for (const part of [seq, marker])
        animate(
          part,
          [
            { scale: '.56', rotate: '-11deg' },
            { scale: '1.22', rotate: '3deg', offset: 0.58 },
            { scale: '1', rotate: '0deg' },
          ],
          330,
        )
    },
    remove() {
      controller.abort()
      observer.disconnect()
    },
  }
}
