import { totals } from './itinerary'
import { icon } from './ui'
import './mileage.css'

export function viewButton(tracing) {
  const name = tracing ? '地点' : '轨迹'
  return `<button class="view-switch" data-act="view" aria-label="切换到${name}视图" title="切换到${name}视图" aria-pressed="${tracing}">${icon(tracing ? 'MapPin' : 'Route', 16)}${name}</button>`
}
export function mileage(segments) {
  const { km, minutes } = totals(segments)
  return `<div class="stats">
 <div><small>预计里程</small><b>${km.toFixed(1)}</b><span>km</span></div>
 <div><small>预计在途</small>${minutes >= 60 ? `<b>${Math.floor(minutes / 60)}</b><span>h</span>` : ''}<b>${minutes >= 60 ? String(minutes % 60).padStart(2, '0') : minutes}</b><span>min</span></div>
 </div>`
}
