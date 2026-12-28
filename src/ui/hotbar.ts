import { BACKPACK, weightOf, type Backpack } from '../player/backpack'
import type { ItemKind } from '../world/layout'
import { el, onTap, show } from './dom'
import { itemPicture, type Pictures } from './itemPicture'

export interface Carried {
  readonly pack: Backpack
  readonly held: { readonly id: number; readonly kind: ItemKind } | null
  /** Slot that the thing in the hand came from. */
  readonly selected: number | null
}

export interface Belongings extends Carried { readonly pictures: Pictures }

export const sameBelongings = (a: Belongings | null, b: Belongings): boolean =>
  a !== null && a.pack === b.pack && a.held === b.held && a.selected === b.selected && a.pictures === b.pictures

const LITRES = 1000
export const soilText = ({ soil }: Backpack): string => `Soil ${Math.round(soil * LITRES)} of ${BACKPACK.maxSoil * LITRES} l`
export const weightText = (pack: Backpack): string => `${weightOf(pack).toFixed(1)} of ${BACKPACK.maxWeight} kg`

/** The row at the bottom: hand, eight slots, soil bag. */
export class Hotbar {
  readonly root = el('div', { class: 'hotbar', 'data-testid': 'hotbar' })
  private last: Belongings | null = null

  /** On a touch screen the slots are buttons; with a mouse they are only a picture. */
  constructor(onSlot: (index: number) => void) {
    onTap(this.root, (target) => {
      const slot = target instanceof Element ? target.closest<HTMLElement>('[data-slot]') : null
      if (slot) onSlot(Number(slot.dataset.slot))
    })
  }

  update(next: Belongings): void {
    if (sameBelongings(this.last, next)) return
    this.last = next
    const { pack, held, selected, pictures } = next
    const hand = el('div', { class: 'slot hand', role: 'img', 'aria-label': `In your hand: ${held?.kind ?? 'nothing'}`, 'data-testid': 'hand', 'data-kind': held?.kind ?? '' }, ...(held ? [itemPicture(pictures, held.id)] : []), el('small', {}, 'hand'))
    const slots = pack.slots.map((slot, index) => {
      const content = slot ? `${slot.items.length} × ${slot.kind}` : 'empty'
      const cell = el('div', { class: slot ? 'slot' : 'slot empty', 'data-slot': String(index), role: 'img', 'aria-label': `Slot ${index + 1}: ${content}${index === selected ? ', in use' : ''}`, 'data-testid': `slot-${index + 1}`, 'data-kind': slot?.kind ?? '' }, el('b', {}, String(index + 1)))
      // What lies on top comes out first.
      const top = slot?.items.at(-1)
      if (top) cell.append(itemPicture(pictures, top.id))
      if (slot && slot.items.length > 1) cell.append(el('em', {}, String(slot.items.length)))
      cell.classList.toggle('on', index === selected)
      return cell
    })
    const soil = el('span', { class: 'soil', 'data-testid': 'soil' }, soilText(pack))
    show(soil, Math.round(pack.soil * LITRES) > 0)
    this.root.replaceChildren(hand, ...slots, soil)
  }
}
