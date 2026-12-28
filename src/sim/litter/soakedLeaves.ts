import { loseLeaf, type Forest, type LeafFlights } from './leafFlights'
import { AFLOAT, floatOn, floats, LEAF, standsStill, type LeafTile } from './leafTile'

/** A leaf is soaked when the water is this deep, metres: the first number, and up to the second more. So they go one after the other. */
const SOAKED = { least: 0.004, more: 0.022 } as const
/** Leaves that float follow the level of the water when it has changed by this much, metres. */
const NOTABLE = 4e-4
/** Where the water is gone a leaf lies on the ground, this high, metres. */
const STRANDED = 0.004

/** What water does to the leaves of one square, where it has come up or gone down since the last look. */
export const soakTile = (tile: LeafTile, forest: Forest, flights: LeafFlights): void => {
  const { spots, states, looks, lifts, count } = tile
  for (let n = 0; n < count; n++) {
    const state = states[n]
    if (state === LEAF.gone || state === LEAF.moving) continue
    const [x, z] = [spots[n * 4]!, spots[n * 4 + 2]!]
    const [surface, floor] = [forest.surfaceAt(x, z), forest.floorAt(x, z)]
    if (state === LEAF.afloat) {
      const y = surface === null ? floor + STRANDED : surface + AFLOAT.above
      if (surface === null) states[n] = LEAF.flat
      else if (Math.abs(spots[n * 4 + 1]! - y) < NOTABLE) continue
      spots[n * 4 + 1] = y
      lifts[n] = y - floor
      tile.moved++
      continue
    }
    const random = looks[n * 4 + 3]!
    if (surface === null || surface - floor < SOAKED.least + SOAKED.more * random) continue
    if (floats(random) && !standsStill(forest.velocityAt(x, z))) {
      flights.launch(tile, n, 0, 0, 0)
      continue
    }
    if (state === LEAF.loose) forest.pile(x, z, -1)
    if (!floats(random)) loseLeaf(tile, n)
    else {
      floatOn(tile, n, surface, floor)
      tile.moved++
    }
  }
}
