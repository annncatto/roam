import {
  ArrowLeft,
  ArrowRight,
  ArrowDown,
  ArrowUp,
  CalendarDays,
  Check,
  ChevronRight,
  ChevronLeft,
  ChevronDown,
  ChevronUp,
  Flag,
  Square,
  Share2,
  Compass,
  Earth,
  Sunrise,
  Shuffle,
  BookOpen,
  GripVertical,
  Info,
  Luggage,
  MapPin,
  MapPinPlus,
  Minus,
  Plus,
  Search,
  X,
  Trash2,
  TrainFront,
  BedDouble,
  CarFront,
  Footprints,
  LocateFixed,
  NotebookPen,
  Download,
  Upload,
  Route,
  Layers,
  LoaderCircle,
  Maximize,
} from 'lucide'
const icons = {
  ArrowLeft,
  ArrowRight,
  ArrowDown,
  ArrowUp,
  CalendarDays,
  Check,
  ChevronRight,
  ChevronLeft,
  ChevronDown,
  ChevronUp,
  Flag,
  Square,
  Share2,
  Compass,
  Earth,
  Sunrise,
  Shuffle,
  BookOpen,
  GripVertical,
  Info,
  Luggage,
  MapPin,
  MapPinPlus,
  Minus,
  Plus,
  Search,
  X,
  Trash2,
  TrainFront,
  BedDouble,
  CarFront,
  Footprints,
  LocateFixed,
  NotebookPen,
  Download,
  Upload,
  Route,
  Layers,
  LoaderCircle,
  Maximize,
}
export const $ = (s, root = document) => root.querySelector(s)
export const esc = (s) =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  )
export function icon(name, size = 20) {
  const paths = typeof name === 'string' ? icons[name] : name
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths
    .map(
      ([tag, attr]) =>
        '<' +
        tag +
        ' ' +
        Object.entries(attr)
          .map(([a, b]) => a + '="' + b + '"')
          .join(' ') +
        '/>',
    )
    .join('')}</svg>`
}
export const btn = (act, i, title, cls = 'round') =>
  `<button type="button" class="${cls}" data-act="${act}" aria-label="${title}" title="${title}">${icon(i)}</button>`
export const modal = $('#modal')
export function dialog(title, html) {
  modal.innerHTML =
    `<div class="heading"><h2>${esc(title)}</h2>${btn('close', 'X', '关闭')}</div>` + html
  $('[data-act=close]', modal).onclick = () => modal.close()
  modal.onclick = (e) => {
    if (e.target === modal && !modal.matches(':hover')) modal.close()
  }
  modal.showModal()
}
let timer
export function toast(text, undo) {
  clearTimeout(timer)
  const t = $('#toast')
  t.hidden = false
  t.textContent = text
  if (undo) {
    t.insertAdjacentHTML('beforeend', '<button>撤销</button>')
    $('button', t).onclick = () => {
      undo()
      t.hidden = true
    }
  }
  timer = setTimeout(() => (t.hidden = true), undo ? 5000 : 2700)
}
export const flag = (code) =>
  /^[A-Z]{2}$/.test(code)
    ? Array.from(code, (c) => String.fromCodePoint(c.charCodeAt(0) + 127397)).join('')
    : ''
