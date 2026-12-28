import type { PadKind } from '../player/pad'
import { el, svg } from './dom'
import { PAD_PICTURES, PICTURE, type PadLabel, type PadPicture } from './padPictures'

/** Radius of the point where a line ends on the controller. */
const END = 2.8

/** In a row with the beginning of its line. */
const labelled = ({ name, does, line: [[, row]] }: PadLabel): HTMLElement =>
  el('li', { style: `top: ${(row / PICTURE.height) * 100}%` }, el('kbd', {}, name), does)

const drawn = ({ shapes, letters, left, right }: PadPicture): SVGSVGElement => {
  const lines = [...left, ...right].map(({ line }) => {
    const [x, y] = line.at(-1)!
    return svg('g', {}, svg('polyline', { points: line.join(' ') }), svg('circle', { cx: x, cy: y, r: END }))
  })
  return svg('svg', { viewBox: `${PICTURE.left} 0 ${PICTURE.right - PICTURE.left} ${PICTURE.height}`, 'aria-hidden': 'true' },
    ...shapes.map(({ look, d }) => svg('path', { class: look, d })),
    svg('g', { class: 'lines' }, ...lines),
    ...Object.entries(letters).map(([letter, [x, y]]) => svg('text', { class: letter, x, y }, letter)))
}

/** A controller, and beside it what each of its buttons does. When it comes and goes is decided in `game/shell/introduction.ts`. */
export class PadChart {
  readonly root = el('section', { class: 'pad-chart', 'aria-label': 'What the buttons of the controller do', 'data-testid': 'pad-chart' })

  show(kind: PadKind): void {
    const picture = PAD_PICTURES[kind]
    const [left, right] = [picture.left, picture.right].map((labels) => el('ul', {}, ...labels.map(labelled)))
    this.root.dataset.kind = kind
    this.root.replaceChildren(left!, drawn(picture), right!)
    this.root.classList.add('on')
  }

  hide(): void { this.root.classList.remove('on') }
}
