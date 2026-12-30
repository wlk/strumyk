import { between, createRandom, type Random } from '../core/random'
import { CANYON, isOnCliff, sideOf, wallHeight, zInRock } from './canyon'
import type { BoulderPlacement } from './layout'
import type { Occupies } from './spots'
import { restingAt, stoneAt } from './stones'
import { halfWidth, streamDistance } from './stream'
import type { TreeIndex } from './woods'

/** Radius of a block for every unit of its scale, metres. */
const RADIUS = 0.13
/**
 * Blocks that came off the walls of the canyon lie at their foot, more of them below high walls: how many tries for every ten metres of a
 * wall, their scales, most of them small, and how far from the wall they rolled, metres.
 */
const FALLEN = { seed: 6133, dense: 7, scale: [1.8, 9.5], rolled: 2.2, partners: 0.5 } as const
/** Below walls lower than this none lie, metres. */
const LOWEST = 2.5
/** Room to trees, and between the blocks and the water, so that one can walk past them on both banks. Metres. */
const ROOM = { tree: 0.35, bank: 1.25 } as const

/** The blocks of the forest that would hang on a wall now lie at its foot. They keep their place in the list, and with it their look. */
export const offTheWalls = (boulders: readonly BoulderPlacement[]): readonly BoulderPlacement[] => boulders.map((stone) => {
  const { x, z, scale } = stone
  const radius = scale * RADIUS
  if (!isOnCliff(x, z, radius)) return stone
  const below = zInRock(x, sideOf(x, z), -radius * 0.8)
  return { ...stone, z: below, y: restingAt(x, below, scale) }
})

const leavesTheWay = (x: number, z: number, radius: number): boolean => Math.abs(streamDistance(x, z)) - radius > halfWidth(x) + ROOM.bank
/** Whether a block can lie there: below a wall that is high enough, beside the way, and on nothing else. */
const hasRoom = (x: number, z: number, side: number, radius: number, toTree: number, trees: TreeIndex, isTaken: Occupies): boolean =>
  wallHeight(x, side) >= LOWEST && leavesTheWay(x, z, radius) && !isTaken(x, z, radius) && trees.isFree(x, z, toTree)

const fallAt = (side: number, trees: TreeIndex, isTaken: Occupies, random: Random): readonly BoulderPlacement[] => {
  const [x, size, away, turn] = [between(random, CANYON.from, CANYON.to), random(), random(), random()]
  const scale = FALLEN.scale[0] + (FALLEN.scale[1] - FALLEN.scale[0]) * size ** 2.6
  const radius = scale * RADIUS
  // The largest ones did not roll far.
  const z = zInRock(x, side, -radius * 0.7 - away ** 2 * FALLEN.rolled * (1 - 0.6 * size))
  if (!hasRoom(x, z, side, radius, ROOM.tree + radius, trees, isTaken)) return []
  const [partnerX, partnerScale] = [x + (radius + 0.25) * (turn < 0.5 ? -1 : 1), scale * between(random, 0.3, 0.55)]
  const partnerZ = zInRock(partnerX, side, -partnerScale * RADIUS - 0.1)
  const stone = stoneAt(random, x, z, scale)
  const hasPartner = random() < FALLEN.partners && hasRoom(partnerX, partnerZ, side, partnerScale * RADIUS, ROOM.tree, trees, isTaken)
  return hasPartner ? [stone, stoneAt(random, partnerX, partnerZ, partnerScale)] : [stone]
}

/** What has come off the walls of the canyon since. */
export const fallenBlocks = (trees: TreeIndex, isTaken: Occupies): readonly BoulderPlacement[] => {
  const tries = Math.round(((CANYON.to - CANYON.from) * FALLEN.dense) / 10)
  return [-1, 1].flatMap((side) => {
    const random = createRandom(FALLEN.seed + side)
    return Array.from({ length: tries }, () => fallAt(side, trees, isTaken, random)).flat()
  })
}
