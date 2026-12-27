import { OLD_SHAPES, type ItemKind } from './kinds'
import type { BoulderPlacement, ItemSpawn, TreePlacement } from './layout'
import { isCalm, slopeAt, STEEPEST } from './looseItems'
import type { Occupies } from './spots'
import { streamDistance, zAt } from './stream'
import { terrainHeight, unshapedHeight } from './terrain'
import { TreeIndex } from './woods'

/** Room that loose things need around their middle, metres. */
const SIZE: Readonly<Record<ItemKind, number>> = { rock: 0.15, stick: 0.35, branch: 0.6, log: 0.9, shovel: 0.6, bark: 0.3, fungus: 0.12, moss: 0.15 }
/** Radius of a boulder per unit of scale, metres. */
export const BOULDER_SIZE = 0.12
/** Steps along the stream in which a free place is looked for, how many of them, and the room to the next trunk, metres. */
const SEARCH = { step: 0.6, tries: 60, toTree: 0.4 } as const

const slopeOf = (item: ItemSpawn): number => slopeAt(terrainHeight, item.x, item.z)
/** Whether the ground below it was made too steep for it. */
const wouldSlide = (item: ItemSpawn): boolean => slopeOf(item) > STEEPEST[item.kind] && slopeAt(unshapedHeight, item.x, item.z) <= STEEPEST[item.kind]

/**
 * Loose things that lie in the way of the places of the photos move to the nearest free spot. They keep their numbers:
 * leaving them out would renumber all others, and with that change how things lie and touch everywhere.
 */
export const movedAside = (items: readonly ItemSpawn[], trees: readonly TreePlacement[], boulders: readonly BoulderPlacement[], isTaken: Occupies): readonly ItemSpawn[] => {
  const index = new TreeIndex(trees)
  const isFree = (item: ItemSpawn, among: readonly ItemSpawn[]): boolean => {
    const { x, z, kind, id, variant } = item
    const size = SIZE[kind]
    return !isTaken(x, z, size) && index.isFree(x, z, size + SEARCH.toTree) && slopeOf(item) <= STEEPEST[kind] && (variant < OLD_SHAPES[kind] || isCalm(x, z))
      && among.every((other) => other.id === id || Math.hypot(other.x - x, other.z - z) > size + SIZE[other.kind])
      && boulders.every((boulder) => Math.hypot(boulder.x - x, boulder.z - z) > size + boulder.scale * BOULDER_SIZE)
  }
  return items.filter((item) => isTaken(item.x, item.z, SIZE[item.kind]) || wouldSlide(item)).reduce((lying, item) => {
    const distance = streamDistance(item.x, item.z)
    const spots = Array.from({ length: SEARCH.tries }, (_, n): ItemSpawn => {
      const x = item.x + (n % 2 ? 1 : -1) * Math.ceil((n + 1) / 2) * SEARCH.step
      return { ...item, x, z: zAt(x, distance) }
    })
    return lying.with(item.id, spots.find((spot) => isFree(spot, lying)) ?? item)
  }, items)
}
