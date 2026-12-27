import type { Sole } from '../../player/soles'
import type { LeafLitter, LitterWeather } from './leafLitter'
import { BOOT_SOLE } from './sweep'

/** Another walker with both boots as they are drawn, always in the same order. */
export interface Booted { readonly soles: readonly Sole[] }

const isSame = (a: Sole, b: Sole): boolean => a.x === b.x && a.y === b.y && a.z === b.z && a.yaw === b.yaw

/** The other players of a room walk through the leaves that this player sees. */
export class OthersInLeaves {
  /** Where the boots of each walker were in the last picture. */
  private readonly last = new Map<number, readonly Sole[]>()
  private arrivals = 0

  constructor(private readonly litter: LeafLitter) {}

  /** Call once per picture, before the own boots move. `walkers` by their number in the room. */
  update(dt: number, walkers: ReadonlyMap<number, Booted>, weather: LitterWeather): void {
    if (dt <= 0) return
    // The number of somebody who left goes to the next one who comes, and they have not walked here from there.
    for (const id of this.last.keys()) if (!walkers.has(id)) this.last.delete(id)
    // Leaves may have come into reach below somebody who has stood there for long.
    const isFresh = this.litter.arrivals !== this.arrivals
    this.arrivals = this.litter.arrivals
    for (const [id, { soles }] of walkers) {
      const before = this.last.get(id)
      soles.forEach((sole, n) => {
        const from = before?.[n]
        if (from && !(isFresh && isSame(from, sole))) this.litter.move(from, sole, BOOT_SOLE, dt, weather)
        else this.litter.lay(sole, BOOT_SOLE, weather)
      })
      this.last.set(id, soles)
    }
  }
}
