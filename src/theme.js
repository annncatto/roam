import './filters.css'
import { dialog, modal, icon } from './ui'
export function themePicker() {
  dialog(
    '地图样式',
    ['自然', '墨色', '雾白']
      .map(
        (s, i) =>
          `<button class="choice" data-theme="${i}">${icon('Layers')}<span>${s}</span>${document.body.dataset.style == i ? icon('Check') : ''}</button>`,
      )
      .join(''),
  )
  for (const b of modal.querySelectorAll('[data-theme]'))
    b.onclick = () => {
      apply(b.dataset.theme)
      modal.close()
    }
}
function apply(id) {
  document.body.dataset.style = id
  dispatchEvent(new Event('roamstyle'))
  try {
    localStorage.setItem('roam.style', id)
  } catch {}
}
try {
  apply(localStorage.getItem('roam.style') || '1')
} catch {
  apply('1')
}
