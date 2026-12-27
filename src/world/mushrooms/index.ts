import { createRandom } from '../../core/random'
import type { Layout } from '../layout'
import { WORLD } from '../stream'
import { TreeIndex } from '../woods'
import { GROWS_OVER, isUp, type Mushroom } from './family'
import { freeGround, growFromSoil } from './soil'
import { growOnWood } from './wood'

export { GROWS_OVER, isUp, type Mushroom }

const SECTION = 16
const SEEDS = { soil: 5200, wood: 7300 } as const

/**
 * Every place in the forest where a mushroom can come up. The season decides which of them do.
 * They are no part of the layout: nothing is held back, moved or saved by them, so old walks go on when they change.
 */
export const growMushrooms = (layout: Layout): readonly Mushroom[] => {
  const index = new TreeIndex(layout.trees)
  const free = freeGround(layout, index)
  const sections = Math.floor((WORLD.playMaxX - WORLD.playMinX) / SECTION)
  // Every section and every piece of wood has numbers of its own: a change in one place leaves all others as they are.
  const fromSoil = Array.from({ length: sections }, (_, n) => growFromSoil(WORLD.playMinX + n * SECTION, SECTION, index, free, createRandom(SEEDS.soil + n)))
  // The places of the photos have the bracket fungi that the photos show, and no others.
  const known = new Set(layout.spots.wood)
  const onWood = layout.wood.filter((wood) => !known.has(wood)).map((wood) => growOnWood(wood, createRandom(SEEDS.wood + Math.round(wood.nodes[0]!.x * 100) * 31 + Math.round(wood.nodes[0]!.z * 100))))
  return [...fromSoil.flat(), ...onWood.flat()]
}
