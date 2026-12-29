import { sunlight, solarPreview } from './solar'

function paint(target, sky) {
  const style = target.style
  style.setProperty('--phase', sky.phase.toFixed(4))
  style.setProperty('--rise', sky.rise.toFixed(4))
  style.setProperty('--sink', sky.sink.toFixed(3))
  style.setProperty('--twilight', (sky.twilight * 90).toFixed(2) + '%')
  style.setProperty('--disc', sky.sun.toFixed(3))
  style.setProperty('--night', sky.night.toFixed(3))
  style.setProperty('--daylight', (sky.daylight * 100).toFixed(2) + '%')
}

// Live light is inherited from the card. A preview only overrides the small
// illustration and can be discarded without touching the itinerary or map.
export function bindSky(card, city, signal) {
  let minute, playing, frame, timer
  function stop() {
    if (!playing) return
    cancelAnimationFrame(frame)
    clearTimeout(timer)
    playing.setAttribute('aria-pressed', 'false')
    playing.parentNode.removeAttribute('style')
    playing = null
  }
  function play(event) {
    event.stopPropagation()
    if (playing) return stop()
    playing = event.currentTarget
    playing.setAttribute('aria-pressed', 'true')
    const scene = playing.parentNode
    const now = Date.now()
    const live = sunlight(city, now)
    const sample = solarPreview(city, now)
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const steps = [0.2, 0.5, 0.8, 1]
      function next() {
        if (!scene.isConnected || card.hidden || !steps.length) return stop()
        paint(scene, sample(steps.shift()))
        timer = setTimeout(next, 1000)
      }
      return next()
    }
    const duration = 4500,
      fadeTime = 300
    const start = performance.now()
    let last = -Infinity
    function draw(time) {
      const elapsed = time - start
      if (!scene.isConnected || card.hidden || elapsed >= duration) return stop()
      frame = requestAnimationFrame(draw)
      if (time - last < 30) return
      last = time
      const t = (elapsed - fadeTime) / (duration - 2 * fadeTime)
      if (t >= 0 && t <= 1) return paint(scene, sample(t))
      const blend = Math.min(elapsed, duration - elapsed) / fadeTime
      const sky = sample(t < 0 ? 0 : 1)
      const fade = { ...live }
      // During a polar day the disc never disappears. Keep its position
      // continuous as the preview begins and returns to the live reading.
      const fields = sky.sun ? Object.keys(sky) : ['daylight', 'twilight', 'sun', 'night']
      for (const key of fields) fade[key] += (sky[key] - live[key]) * blend
      // On a daytime replay the two discs share part of the sky.
      if (live.sun && sky.night) {
        fade.sun = live.sun * Math.max(0, 1 - 2 * blend)
        fade.night = sky.night * Math.max(0, 2 * blend - 1)
      }
      paint(scene, fade)
    }
    draw(start)
  }
  signal.addEventListener('abort', stop, { once: true })
  document.addEventListener('visibilitychange', stop, { signal })
  return (now) => {
    if (playing && !playing.isConnected) stop()
    const control = card.querySelector('.sun-cycle')
    if (control) control.onclick = play
    const tick = Math.floor(now / 60000)
    if (minute !== tick) {
      minute = tick
      paint(card, sunlight(city, now))
    }
  }
}
