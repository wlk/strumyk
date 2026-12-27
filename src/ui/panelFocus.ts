import type { Direction, PanelPress } from '../player/padControls'

/** Where something is on the page, pixels. */
export interface Box {
  readonly left: number
  readonly top: number
  readonly right: number
  readonly bottom: number
  /** Left and right change its value instead of leaving it. */
  readonly slides?: boolean
}

const middle = ({ left, right }: Box): number => (left + right) / 2
/** Next to each other: the middle of one is at the height of the other. */
const inLine = (a: Box, b: Box): boolean => {
  const height = (b.top + b.bottom) / 2
  return height > a.top && height < a.bottom
}

const nearest = (candidates: readonly number[], distance: (index: number) => number): number | null =>
  candidates.length === 0 ? null : candidates.reduce((best, index) => (distance(index) < distance(best) ? index : best))

/** Which box is next in that direction, or null at the end. */
export const pickNext = (boxes: readonly Box[], from: number, direction: Direction): number | null => {
  const here = boxes[from]
  if (!here) return null
  const others = boxes.map((_, index) => index).filter((index) => index !== from)
  if (direction === 'left' || direction === 'right') {
    const sign = direction === 'right' ? 1 : -1
    const beside = others.filter((index) => inLine(here, boxes[index]!) && (middle(boxes[index]!) - middle(here)) * sign > 0)
    return nearest(beside, (index) => Math.abs(middle(boxes[index]!) - middle(here)))
  }
  const sign = direction === 'down' ? 1 : -1
  // Nobody gets sideways out of a slider. So the way up and down leads through everything in its row, or a switch beside it could never be reached.
  const beside = others.filter((index) => inLine(here, boxes[index]!))
  if ([from, ...beside].some((index) => boxes[index]!.slides)) {
    const next = nearest(beside.filter((index) => (boxes[index]!.left - here.left) * sign > 0), (index) => Math.abs(boxes[index]!.left - here.left))
    if (next !== null) return next
  }
  const beyond = others.filter((index) => !inLine(here, boxes[index]!) && (boxes[index]!.top - here.top) * sign > 0)
  const first = nearest(beyond, (index) => Math.abs(boxes[index]!.top - here.top))
  if (first === null) return null
  const row = beyond.filter((index) => index === first || inLine(boxes[first]!, boxes[index]!))
  if (row.some((index) => boxes[index]!.slides)) return nearest(row, (index) => boxes[index]!.left * sign)
  return nearest(row, (index) => Math.abs(middle(boxes[index]!) - middle(here)))
}

/** Text fields are left out: nobody can type with a controller, and on a phone they would bring up the keyboard. */
const REACHABLE = 'button:not(:disabled), summary, a[href], input[type=range]:not(:disabled), input[type=checkbox]:not(:disabled)'
/** One press moves a slider by this share of its way. */
const SLIDER_STEP = 0.05
const isSlider = (element: HTMLElement): element is HTMLInputElement => element instanceof HTMLInputElement && element.type === 'range'
const boxOf = (element: HTMLElement): Box => {
  const { left, top, right, bottom } = element.getBoundingClientRect()
  return { left, top, right, bottom, slides: isSlider(element) }
}

/** Moves through a panel and uses it without mouse and keyboard. */
export const useWithPad = (panel: HTMLElement, press: PanelPress): void => {
  const reachable = [...panel.querySelectorAll<HTMLElement>(REACHABLE)].filter((element) => element.checkVisibility())
  const { activeElement } = document
  const from = reachable.findIndex((element) => element === activeElement)
  if (from < 0) return reachable[0]?.focus()
  const current = reachable[from]!
  if (press === 'press') return current.click()
  if (press === 'back') return
  if (isSlider(current) && (press === 'left' || press === 'right')) return slide(current, press === 'right' ? 1 : -1)
  const next = pickNext(reachable.map(boxOf), from, press)
  if (next === null) return
  reachable[next]!.focus({ preventScroll: true })
  reachable[next]!.scrollIntoView({ block: 'nearest' })
}

const slide = (slider: HTMLInputElement, sign: 1 | -1): void => {
  const [min, max] = [Number(slider.min), Number(slider.max)]
  // The browser keeps the value within its range.
  slider.value = String(Number(slider.value) + sign * (max - min) * SLIDER_STEP)
  slider.dispatchEvent(new Event('input', { bubbles: true }))
}
