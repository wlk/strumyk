import { smoothstep } from '../../core/math'
import { extentOf, type PlaceName } from '../../world/places'
import { isIndoors } from '../../world/site'
import { BARS, FALLS, fenWeight, gorgeWeight, halfWidth, meadowWeight, streamDistance, treeDensity } from '../../world/stream'

/** What the land is like around a place, as far as one hears it. */
export interface Land {
  /** How dense the forest is, how much tall grass and reed there is, and how close rock walls stand on both sides, 0..1. */
  readonly trees: number
  readonly grass: number
  readonly walls: number
  /** Metres to the nearest pond or lake. */
  readonly stillWater: number
  /** All the falls that can be heard, 1 right beside one of a metre. */
  readonly falls: number
  /** Direction to the stream or the pond, radians from +x to +z. */
  readonly waterSide: number
}

/** Water that hardly moves. */
const STILL: readonly PlaceName[] = ['beaverPond', 'pond', 'lake']
const PONDS = STILL.map(extentOf)
/** Water that comes over a dam or a weir falls less than their whole height, because it runs through them too. */
const OVER_BARS = 0.5
const DROPS = [...FALLS, ...BARS.map(({ x, height }) => ({ x, drop: height * OVER_BARS }))]
/** At this distance half of a fall is left, metres. */
const FALL_CARRIES = 4
/** Rock walls throw sound back this close to the stream, and no more this far from it, metres. */
const WALLS = [5, 13] as const
/** The masonry of the tower throws back less than a gorge: it has no roof and no door. */
const MASONRY = 0.5
/** Reeds and sedges of the fen, compared to a meadow. */
const REEDS = 0.45

export const landAt = (x: number, z: number): Land => {
  const across = streamDistance(x, z)
  const fromWater = Math.max(0, Math.abs(across) - halfWidth(x))
  return {
    trees: treeDensity(x),
    grass: Math.max(meadowWeight(x), REEDS * fenWeight(x)),
    walls: isIndoors(x, z) ? MASONRY : gorgeWeight(x) * (1 - smoothstep(...WALLS, Math.abs(across))),
    stillWater: Math.min(...PONDS.map(([from, to]) => Math.hypot(Math.max(0, from - x, x - to), fromWater))),
    falls: DROPS.reduce((sum, fall) => sum + fall.drop / (1 + ((fall.x - x) ** 2 + fromWater ** 2) / FALL_CARRIES ** 2), 0),
    waterSide: across > 0 ? -Math.PI / 2 : Math.PI / 2,
  }
}
