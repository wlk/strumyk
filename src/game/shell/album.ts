import type { Belongings, Carried } from '../../ui/hotbar'
import type { Pictures } from '../../ui/itemPicture'

/** Takes the picture of a thing, by its number. */
export interface Camera { take(id: number): Promise<ImageData> }

/** The numbers of all things that the player carries: first what can be seen, in the hand and on top of each stack. */
const numbersOf = ({ pack, held }: Pick<Carried, 'pack' | 'held'>): readonly number[] => {
  const stacks = pack.slots.map((slot) => slot?.items.map(({ id }) => id) ?? [])
  return [...(held ? [held.id] : []), ...stacks.flatMap((ids) => ids.slice(-1)), ...stacks.flatMap((ids) => ids.slice(0, -1).reverse())]
}

/**
 * The pictures of the things that the player carries. Each is taken once, one after the other, and thrown away when the thing is
 * put down. They outlive the view: another quality, or a graphics card that was taken away, does not empty the bar.
 */
export class Album {
  private pictures: Pictures = new Map()
  private carried: Pick<Carried, 'pack' | 'held'> | null = null
  private wanted: readonly number[] = []
  private isTaking = false
  /** This one takes no more pictures. The next view comes with a new one. */
  private broken: Camera | null = null

  /** Call for every picture of the forest, after it. */
  show(carried: Carried, camera: Camera): Belongings {
    if (carried.pack !== this.carried?.pack || carried.held !== this.carried.held) this.sort(carried)
    if (!this.isTaking && camera !== this.broken) {
      const next = this.wanted.find((id) => !this.pictures.has(id))
      if (next !== undefined) void this.take(next, camera)
    }
    return { ...carried, pictures: this.pictures }
  }

  private sort({ pack, held }: Carried): void {
    this.carried = { pack, held }
    this.wanted = numbersOf({ pack, held })
    if ([...this.pictures.keys()].every((id) => this.wanted.includes(id))) return
    this.pictures = new Map([...this.pictures].filter(([id]) => this.wanted.includes(id)))
  }

  private async take(id: number, camera: Camera): Promise<void> {
    this.isTaking = true
    try {
      const picture = await camera.take(id)
      if (this.wanted.includes(id)) this.pictures = new Map([...this.pictures, [id, picture]])
    } catch (error) {
      // Phones take the graphics card away from pages in the background, and the picture with it.
      console.warn('No picture of a thing in the backpack', error)
      this.broken = camera
    } finally {
      this.isTaking = false
    }
  }
}
