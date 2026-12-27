import { el } from './dom'

/** A name and where it stands in the picture: -1..1 from the left and from the bottom. */
export interface ShownName { readonly id: number; readonly name: string; readonly x: number; readonly y: number; /** How clearly it is read, 0..1. */ readonly strength: number }

/** A name that is further outside the picture than this is not drawn at all. */
const EDGE = 1.2

/**
 * The names of the other walkers, over their heads. A name was chosen by somebody else: it is only ever put on the
 * page as text.
 */
export class NameTags {
  // Whoever has the page read to them hears the names in the settings, not each time a walker comes into the picture.
  readonly root = el('div', { class: 'name-tags', 'data-testid': 'name-tags', 'aria-hidden': 'true' })
  private tags: ReadonlyMap<number, HTMLElement> = new Map()

  update(shown: readonly ShownName[]): void {
    if (shown.length === 0 && this.tags.size === 0) return
    this.keep(shown)
    for (const { id, name, x, y, strength } of shown) {
      const tag = this.tags.get(id)!
      if (tag.textContent !== name) tag.textContent = name
      const inside = Math.abs(x) < EDGE && Math.abs(y) < EDGE
      tag.hidden = !inside
      if (!inside) continue
      tag.style.left = `${((x + 1) * 50).toFixed(2)}%`
      tag.style.top = `${((1 - y) * 50).toFixed(2)}%`
      tag.style.opacity = strength.toFixed(2)
    }
  }

  /** A tag for every name that is shown, and none for the others. */
  private keep(shown: readonly ShownName[]): void {
    if (shown.length === this.tags.size && shown.every(({ id }) => this.tags.has(id))) return
    for (const [id, tag] of this.tags) if (!shown.some((one) => one.id === id)) tag.remove()
    this.tags = new Map(shown.map(({ id }) => [id, this.tags.get(id) ?? this.add()]))
  }

  private add(): HTMLElement {
    const tag = el('span', { class: 'name-tag', 'data-testid': 'name-tag' })
    this.root.append(tag)
    return tag
  }
}
