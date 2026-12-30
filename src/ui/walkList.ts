import type { WalkSummary } from '../game/walkShelf'
import { PLACES, type PlaceName } from '../world/places'
import { el, show } from './dom'

const PLACE_NAMES: Readonly<Record<PlaceName, string>> = {
  spring: 'Source', brook: 'Brook', canyon: 'Canyon', cascades: 'Cascades', beaverPond: 'Beaver pond', footbridge: 'Footbridge', gorge: 'Gorge', ravine: 'Ravine', floodplain: 'Floodplain',
  pond: 'Pond', outlet: 'Below the pond', meadow: 'Meadow', mill: 'Old mill', boulders: 'Rapids', islands: 'Islands', oldForest: 'Old forest', lake: 'Lake', end: 'End of the lake',
}

/** Walks from another version may have stopped at a place that is gone. */
const placeName = (place: string): string => {
  const known = PLACES.find(({ name }) => name === place)
  return known ? PLACE_NAMES[known.name] : 'Forest'
}

/** Seconds in which a second press on the same button really deletes. */
const SURE_SECONDS = 4

type Travelled = Pick<WalkSummary, 'seconds' | 'metres'>

const timeOf = (seconds: number): string => {
  const minutes = Math.round(seconds / 60)
  const [hours, rest] = [Math.floor(minutes / 60), minutes % 60]
  return hours > 0 ? `${hours} h ${rest} min` : minutes > 1 ? `${minutes} minutes` : minutes === 1 ? '1 minute' : 'Less than a minute'
}
/** Kilometres, and tens of metres for the first of them. */
const distanceOf = (metres: number): string => {
  const tens = Math.round(metres / 10) * 10
  return tens < 1000 ? `${tens} m` : `${(metres / 1000).toFixed(1)} km`
}
/** "35 minutes played, 2.4 km walked". Older versions did not count the metres. */
const travelled = ({ seconds, metres }: Travelled): string =>
  [`${timeOf(seconds)} played`, ...(metres === undefined ? [] : [`${distanceOf(metres)} walked`])].join(', ')

/** "35 minutes played, 2.4 km walked, saved 26 Dec, 21:40". */
export const walkDetails = (walk: Travelled & Pick<WalkSummary, 'savedAt'>, timeZone?: string): string => {
  const when = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone }).format(walk.savedAt)
  return `${travelled(walk)}, saved ${when}`
}

/** What all walks add up to. One alone says so itself. */
export const walkTotals = (walks: readonly Travelled[]): string => {
  if (walks.length < 2) return ''
  const counted = walks.flatMap(({ metres }) => metres ?? [])
  const sum = (values: readonly number[]): number => values.reduce((all, value) => all + value, 0)
  return `All walks together: ${travelled({ seconds: sum(walks.map(({ seconds }) => seconds)), metres: counted.length > 0 ? sum(counted) : undefined })}.`
}

export interface WalkCallbacks {
  readonly onChange: (id: number) => void
  readonly onNew: () => void
  readonly onCopy: () => void
  readonly onRemove: (id: number) => void
  readonly onClear: () => void
}

export interface Shelf {
  readonly walks: readonly WalkSummary[]
  /** The browser lets the game save. */
  readonly canSave: boolean
  readonly isFull: boolean
}

/** The saved walks in the settings: go on with another one, begin anew, keep a copy, delete. */
export class WalkList {
  private readonly title = el('summary', { 'data-testid': 'walks' })
  private readonly list = el('ul')
  private readonly hint = el('p', { 'data-testid': 'walks-hint' })
  private readonly totals = el('p', { 'data-testid': 'walks-totals' })
  private readonly begin = this.button('New walk', 'walk-new', () => this.callbacks.onNew())
  private readonly copy = this.button('Keep a copy', 'walk-copy', () => this.callbacks.onCopy())
  private readonly clear = this.careful('Delete all', 'walk-clear', () => this.callbacks.onClear())
  readonly root = el('details', { class: 'walks' }, this.title, this.hint, el('div', { class: 'options' }, this.begin, this.copy, this.clear), this.list, this.totals)

  constructor(private readonly callbacks: WalkCallbacks) {}

  update({ walks, canSave, isFull }: Shelf): void {
    this.title.textContent = walks.length > 0 ? `Saved walks (${walks.length})` : 'Saved walks'
    this.hint.textContent = !canSave ? 'This browser does not let the game save anything.'
      : isFull ? 'The list is full. Delete a walk to make room for another one.'
      : 'The walk is saved by itself. A new walk does not touch the others.'
    this.begin.disabled = isFull
    this.copy.disabled = isFull || !canSave
    show(this.clear, walks.length > 1)
    const totals = walkTotals(walks)
    this.totals.textContent = totals
    show(this.totals, totals !== '')
    const focused = this.list.contains(document.activeElement)
    this.list.replaceChildren(...walks.map((walk) => this.row(walk)))
    // The button that was pressed may be gone: keyboard users go on from the title.
    if (focused) this.title.focus()
  }

  private row(walk: WalkSummary): HTMLElement {
    const { id, isCurrent, fits, place } = walk
    const { onChange, onRemove } = this.callbacks
    const note = isCurrent ? 'This walk. ' : fits ? '' : 'The forest has changed since, it cannot go on. '
    return el('li', { 'data-testid': `walk-${id}`, ...(isCurrent ? { 'aria-current': 'true' } : {}) },
      el('span', {}, placeName(place), el('small', {}, `${note}${walkDetails(walk)}`)),
      el('div', { class: 'options' }, ...(isCurrent || !fits ? [] : [this.button('Go on', `walk-${id}-change`, () => onChange(id))]),
        this.careful(isCurrent ? 'Start again' : 'Delete', `walk-${id}-remove`, () => onRemove(id))))
  }

  private button(label: string, testId: string, act: () => void): HTMLButtonElement {
    const element = el('button', { type: 'button', 'data-testid': testId }, label)
    element.addEventListener('click', act)
    return element
  }

  /** Asks once more before it deletes: the first press only changes the words on the button. */
  private careful(label: string, testId: string, act: () => void): HTMLButtonElement {
    let timer = 0
    const calm = (): void => {
      clearTimeout(timer)
      timer = 0
      element.textContent = label
      element.classList.remove('sure')
    }
    const element = this.button(label, testId, () => {
      if (timer) { calm(); act(); return }
      element.textContent = 'Really delete?'
      element.classList.add('sure')
      timer = window.setTimeout(calm, SURE_SECONDS * 1000)
    })
    return element
  }
}
