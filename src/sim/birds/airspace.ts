import { SPECIES } from '../../world/treeSkeleton'
import type { Habitat } from '../fauna/habitat'

/** Twigs reach so much higher than the height that a tree is said to have. */
const TWIGS = 1.06
/** Trees up to this far away count for the height of the crowns at a place, metres. */
const CROWN = 5
/** Trunks stand so far to the side of their foot, metres per metre of height: they lean, and bend. */
const LEANS = 0.06
/** No trunk is wider than this with all that, metres from its middle. */
const WIDEST = 1.6
/** From this height above the ground on nothing is in the way but trees, metres. */
const LOW = 2.6

export interface Trunk { readonly x: number; readonly z: number; readonly r: number }

/** The air over the forest: how high up it is free. */
export class Airspace {
  constructor(private readonly habitat: Habitat) {}

  /** Ground, or water. */
  levelAt(x: number, z: number): number { return this.habitat.levelAt(x, z) }

  /** The top of the crowns around a place, or the ground where nothing grows. */
  roofAt(x: number, z: number): number {
    let roof = this.habitat.levelAt(x, z)
    for (const tree of this.habitat.trees.between(x - CROWN, x + CROWN)) {
      if ((tree.x - x) ** 2 + (tree.z - z) ** 2 < CROWN * CROWN) roof = Math.max(roof, tree.y + SPECIES[tree.species]!.height * tree.scale * TWIGS)
    }
    return roof
  }

  /** Trunks that reach up to a place in the air and stand within so many metres of it, as wide as they are at this height. */
  trunksNear(x: number, y: number, z: number, reach: number): readonly Trunk[] {
    const trunks: Trunk[] = []
    for (const tree of this.habitat.trees.between(x - reach - WIDEST, x + reach + WIDEST)) {
      if ((tree.x - x) ** 2 + (tree.z - z) ** 2 > (reach + WIDEST) ** 2) continue
      const { height, radius, footprint } = SPECIES[tree.species]!
      if (tree.y + height * tree.scale * TWIGS > y) trunks.push({ x: tree.x, z: tree.z, r: (radius + footprint) * tree.scale + Math.max(0, y - tree.y) * LEANS })
    }
    return trunks
  }

  /** How many metres are left from a place in the air to the next trunk, looked for within `reach`. */
  trunkBeside(x: number, y: number, z: number, reach: number): number {
    return this.trunksNear(x, y, z, reach).reduce((room, trunk) => Math.min(room, Math.hypot(trunk.x - x, trunk.z - z) - trunk.r), reach)
  }

  /** Whether a bird with so much room around it can be here without touching anything. */
  isOpen(x: number, y: number, z: number, room: number): boolean {
    const above = y - this.levelAt(x, z)
    return above > 0.25 && (above > LOW || this.habitat.isFree(x, z, room * 0.4)) && this.trunkBeside(x, y, z, room) >= room
  }
}
