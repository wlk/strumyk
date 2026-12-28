import { el, show } from './dom'
import { sameBelongings, soilText, weightText, type Belongings } from './hotbar'
import { itemPicture } from './itemPicture'

const NAMES = { rock: 'Rock', stick: 'Stick', shovel: 'Shovel', branch: 'Branch', bark: 'Bark', fungus: 'Fungus', moss: 'Moss' } as const

export interface BackpackCallbacks {
  readonly onTake: (slot: number) => void
  readonly onDrop: (slot: number) => void
  readonly onStow: () => void
  readonly onClose: () => void
}

const button = (label: string, testId: string, onClick: () => void): HTMLButtonElement => {
  const element = el('button', { type: 'button', 'data-testid': testId }, label)
  element.addEventListener('click', onClick)
  return element
}

/** Everything the player carries, with buttons to take it in the hand or put it down. */
export class BackpackPanel {
  readonly root = el('section', { class: 'bag', 'aria-label': 'Backpack', 'data-testid': 'backpack' })
  private readonly list = el('ul')
  private readonly totals = el('p', { class: 'totals' })
  private readonly close: HTMLButtonElement
  private last: Belongings | null = null

  constructor(private readonly callbacks: BackpackCallbacks) {
    this.close = button('Close', 'backpack-close', callbacks.onClose)
    this.root.append(el('header', {}, el('h2', {}, 'Backpack'), this.close), this.totals, this.list)
    show(this.root, false)
  }

  get isOpen(): boolean { return !this.root.hidden }

  toggle(open: boolean): void {
    show(this.root, open)
    if (open) this.close.focus()
    else if (this.root.contains(document.activeElement)) (document.activeElement as HTMLElement).blur()
  }

  update(next: Belongings): void {
    if (!this.isOpen || sameBelongings(this.last, next)) return
    this.last = next
    const { pack, held, pictures } = next
    const { onTake, onDrop, onStow } = this.callbacks
    this.totals.textContent = `${weightText(pack)}. ${soilText(pack)}.`
    const rows = pack.slots.flatMap((slot, index) => {
      const top = slot?.items.at(-1)
      if (!slot || !top) return []
      const mass = slot.items.reduce((sum, item) => sum + item.mass, 0)
      const name = `${NAMES[slot.kind]}${slot.items.length > 1 ? ` × ${slot.items.length}` : ''}`
      return [el('li', {}, itemPicture(pictures, top.id), el('span', {}, name, el('small', {}, `${mass.toFixed(1)} kg`, el('span', { class: 'keys-only' }, `, key ${index + 1}`))),
        button('Take', `take-${index + 1}`, () => onTake(index)), button('Put down', `drop-${index + 1}`, () => onDrop(index)))]
    })
    const inHand = held && held.kind !== 'branch' && held.kind !== 'log'
      ? [el('li', {}, itemPicture(pictures, held.id), el('span', {}, NAMES[held.kind], el('small', {}, 'in your hand')), button('Put in backpack', 'stow', onStow))]
      : []
    const empty = rows.length + inHand.length === 0 ? [el('li', { class: 'empty' }, 'Nothing yet. ', el('span', { class: 'keys-only' }, 'Pick things up with E and put them away with R.'),
      el('span', { class: 'touch-only' }, 'Pick things up and put them away with the buttons on the right.'),
      el('span', { class: 'pad-only' }, 'Pick things up with X and put them away with Y.'))] : []
    const focused = this.list.contains(document.activeElement) ? document.activeElement?.getAttribute('data-testid') : null
    this.list.replaceChildren(...inHand, ...rows, ...empty)
    // Keyboard users stay on the same button, or on Close if it is gone.
    if (focused) (this.list.querySelector<HTMLElement>(`[data-testid="${focused}"]`) ?? this.close).focus()
  }
}
