// Keep each facade, roof and its lit windows in the same local coordinate system.
function block(x, y, width, columns, rows, roof = '') {
  const dx = width / (columns + 1)
  let lights = ''
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < columns; c++) {
      if ((x + 7 * r + 3 * c + r * c) % 5 < 2) continue
      lights += `M${Math.round((c + 1) * dx - 1.5)} ${6 + r * 9}h3v5h-3Z`
    }
  }
  return `<g transform="translate(${x} ${y})"><path d="M0 0h${width}v100H0Z ${roof}"/><path class="lit" d="${lights}"/></g>`
}
const ridge =
  '<path class="far" d="M0 87L52 48 71 53 86 49 111 65 142 53 148 55 177 38 191 42 218 21 227 24 240 17V100H0Z"/>'
const skyline = `<path class="far" d="M0 100V64H67V43H73V38H77V42H84V59H89V50H98V62H115V55H123V46H131V61H143V51H158V41H162V34H170V38H176V60H193V46H209V24H220V36H227V18H240V100Z"/>
<path class="middle" d="M0 100V80H73V66H85V57H91V55H96V73H109V67H122V59H142V74H152V56H158V48H165V55H173V46H188V65H203V38H217V50H226V32H240V100Z"/>`
const quay = '<path d="M0 100V88L99 83 134 75H151V82H201V72H240V100Z"/>'
const pine = '<path d="M-11 0L-5 -12H-8L-3 -23H-6L0 -38 6 -23H3L8 -12H5L11 0Z"/>'
const scenes = {
  city:
    skyline +
    quay +
    block(102, 70, 21, 2, 1) +
    block(137, 64, 20, 2, 2, 'M5 0v-4h10v4Z') +
    block(158, 74, 17, 2, 1) +
    block(174, 36, 24, 3, 6, 'M3 0v-7h5v-7h3V-24h2v10h3v7h5v7Z') +
    block(194, 63, 18, 2, 2) +
    block(218, 48, 28, 4, 5, 'M4 0v-5h13v5Z'),
  museum:
    skyline +
    `<path d="M0 100V86H92V76H114V65H126V55H229V64H240V100Z M119 52L178 29 235 52Z"/>
    <path class="lit" d="M151 46L178 35 205 46Z M136 59H220V62H136Z"/>
    <path class="middle" d="M128 89H230V92H128Z M122 94H236V97H122Z"/>
    <path class="lit" d="M140 65h6v19h-6Z M157 65h6v19h-6Z M174 65h6v19h-6Z M191 65h6v19h-6Z M208 65h6v19h-6Z"/>`,
  waterfront: `<path class="far" d="M0 71V54H79V47H86V58H100V50H111V65H140V57H150V63H182V49H189V35H198V51H213V30H232V49H240V72Z"/>
    <path class="water" d="M0 70H240V100H0Z"/>
    <path fill="none" stroke="currentColor" stroke-width="2" d="M32 45Q107 84 166 29Q195 55 245 57M85 60V70M104 60V68M123 55V67M140 49V66M154 39V65M184 42V63M203 50V62M222 55V62"/>
    <path d="M0 72L240 58V64L0 78Z M162 76V24H169V76Z M0 100V90L79 81H110V87L142 93H222L240 85V100Z M134 79H158L152 83H138Z M146 76V68L153 76Z"/>
    <path class="lit" d="M170 79h29v2h-29Z M187 84h42v2h-42Z M113 86h15v2h-15Z"/>`,
  hotel:
    skyline +
    quay +
    block(120, 58, 34, 4, 3) +
    block(156, 34, 45, 5, 6, 'M-3 0v-4h51v4ZM9 -4v-6h19v6Z') +
    block(205, 51, 38, 4, 5),
  train:
    skyline +
    `<path fill="none" stroke="currentColor" stroke-width="1.8" d="M91 46V82M88 46H112L91 53M181 19V58M176 19H209L181 30M36 52L240 11M36 64L240 22"/>
    <g transform="matrix(1 -.19 0 1 0 21)">
    <path d="M0 87H240V130H0Z M82 85Q93 67 123 64H240V85Z"/>
    <path class="lit" d="M100 77Q112 68 131 68L125 77Z M139 69H149V77H139Z M157 69H167V77H157Z M175 69H185V77H175Z M193 69H203V77H193Z M211 69H221V77H211Z M229 69H239V77H229Z"/>
    <path class="middle" d="M120 81H240V83H120Z M50 91H240V94H50Z"/></g>`,
  airport:
    ridge +
    `<path class="middle" d="M0 100V80H74V70H128V79H157V69H240V100Z"/>
    <path transform="translate(39 13) scale(.82)" d="M63 60L86 51 79 35 85 34 98 46 134 32 104 15 115 12 154 24 179 15Q198 10 201 17L159 37 136 64 126 66 136 46 99 57 91 67 85 68 87 58Z"/><path d="M0 100V91L203 78V62L196 49H225L218 62V79H240V100Z"/>
    <path class="lit" d="M201 52H220L218 57H203ZM109 90h10v2h-10ZM146 87h9v2h-9ZM181 84h9v2h-9Z"/>`,
  hills:
    ridge +
    `<path class="middle" d="M0 89L66 59 97 64 113 72 138 63 152 65 183 43 196 51 204 49 219 57 240 44V100H0Z"/>
    <path d="M0 100V85L91 95 138 80 155 79 169 68 184 64 203 55 227 39 240 32V100Z"/>
    <g transform="translate(220 54)">${pine}</g><g transform="translate(201 64) scale(.66)">${pine}</g><g transform="translate(181 75) scale(.48)">${pine}</g>`,
}

export function stopSymbol(p) {
  const name = p.name
  if (p.kind === 'hotel' || p.anchor === 'hotel') return 'hotel'
  if (/机场|空港|airport/i.test(name)) return 'airport'
  if (p.kind === 'station' || /火车站|铁路|railway/i.test(name)) return 'train'
  if (/博物|美术馆|剧院|展览馆|艺术馆|纪念堂|museum|gallery|theatre/i.test(name)) return 'museum'
  if (
    /海岸|海滨|海滩|沙滩|海水|码头|港口|海湾|外滩|滨江|大桥|栈桥|湖畔|江畔|beach|harbou?r|bridge|pier/i.test(
      name,
    )
  )
    return 'waterfront'
  if (
    /山(?!路|街|大道|区|广场)|公园|湖|森林|峡谷|瀑布|雪峰|草原|花园|mountain|forest|\bpark\b/i.test(name)
  )
    return 'hills'
  return 'city'
}
export function scene(kind = 'hills') {
  return `<span class="stop-scene" data-scene="${kind}">
    <i class="sun-disc"></i><i class="night-disc"><svg viewBox="0 0 32 32"><path fill="#ffefa9" d="M13 1A15 15 0 1 0 30 22A14 14 0 0 1 13 1Z"/></svg></i>
    <svg class="land" viewBox="0 0 240 100" preserveAspectRatio="none" fill="currentColor">${scenes[kind]}</svg>
    <svg viewBox="0 0 240 100" preserveAspectRatio="none" fill="currentColor"><path class="burn" d="${__PAPER_EDGE__}"/></svg>
    <button type="button" class="sun-cycle" aria-label="预览一天的日照" aria-pressed="false"></button>
  </span>`
}
