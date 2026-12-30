import { between, createRandom, type Random } from '../../core/random'
import type { BoulderPlacement } from '../layout'
import type { Occupies } from '../spots'
import { stoneAt } from '../stones'
import { WORLD } from '../stream'
import type { TreeIndex } from '../woods'
import { MOUNTAIN } from './mountain'
import { BOULDER_RADIUS, isBlocked, isOnMountain, randomOf, walkedAt } from './room'

/** Rock that comes out of the ground: the middle and half of the size of such a place, metres, how many blocks there are, and their scales. */
interface Crag { readonly x: number; readonly z: number; readonly reach: readonly [number, number]; readonly count: number; readonly scale: readonly [number, number] }
const CRAGS: readonly Crag[] = [
  // On the top of the mountain, behind the edge from which things roll down: something to sit on and to look out from.
  { x: MOUNTAIN.x + 2.6, z: MOUNTAIN.z + 2.8, reach: [2.1, 1.3], count: 6, scale: [6, 13] },
  // A step in its western slope, beside the path.
  { x: 13.4, z: 53, reach: [2.6, 1.2], count: 5, scale: [5, 10] },
  { x: 60, z: 47, reach: [3.4, 2], count: 7, scale: [6, 14] },
  // The rock ledges.
  { x: -297, z: 24, reach: [15, 6], count: 17, scale: [4, 11] }, { x: 288, z: -29, reach: [14, 6], count: 15, scale: [4, 10] },
  // At the foot of the wall of the sand pit.
  { x: 351, z: 35, reach: [7.5, 1.6], count: 9, scale: [3, 8] }, { x: 341.5, z: 28, reach: [1.4, 4], count: 5, scale: [3, 6] },
  // The grey crags.
  { x: 398, z: -31.5, reach: [6, 3], count: 14, scale: [6, 17] },
]
/** Single blocks on the slopes of the mountain, and in every stretch of 16 m on both sides of the valley: how many, and their scales. */
const LONE = { mountain: 34, scale: [2.2, 7.5], stretch: 16, perStretch: 0.9, small: [1.8, 5.2], beside: 0.45 } as const
const TRIES = 30

/** Blocks of the crags may lean on each other. Those that lie alone need room to trees and ways. */
export const placeCrags = (trees: TreeIndex, isTaken: Occupies, seed: number): readonly BoulderPlacement[] => {
  const random = createRandom(seed)
  const crags = CRAGS.flatMap(({ x, z, reach: [long, wide], count, scale }) => Array.from({ length: count }, (_, n) => {
    const [away, turn] = [Math.sqrt(random()), random() * Math.PI * 2]
    // The largest ones first, in the middle.
    const share = n / count
    return stoneAt(random, x + Math.cos(turn) * away * long * (0.35 + share), z + Math.sin(turn) * away * wide * (0.35 + share), scale[1] - (scale[1] - scale[0]) * Math.min(1, share + random() * 0.25))
  }))
  return [...crags, ...loneOnMountain(trees, isTaken, random), ...loneInForest(trees, isTaken, seed)]
}

type Somewhere = () => readonly [x: number, z: number, scale: number]
const findRoom = (somewhere: Somewhere, trees: TreeIndex, isTaken: Occupies): ReturnType<Somewhere> | undefined => Array.from({ length: TRIES }, somewhere)
  .find(([x, z, scale]) => !isBlocked(x, z, scale * BOULDER_RADIUS, isTaken) && trees.isFree(x, z, 0.3 + scale * BOULDER_RADIUS))

const loneOnMountain = (trees: TreeIndex, isTaken: Occupies, random: Random): readonly BoulderPlacement[] =>
  Array.from({ length: LONE.mountain }, () => {
    const place = findRoom(() => {
      const [away, turn] = [between(random, MOUNTAIN.top + 3, MOUNTAIN.foot), random() * Math.PI * 2]
      return [MOUNTAIN.x + Math.cos(turn) * away, MOUNTAIN.z + Math.sin(turn) * away, between(random, ...LONE.scale)]
    }, trees, isTaken)
    return place ? [stoneAt(random, ...place)] : []
  }).flat()

const loneInForest = (trees: TreeIndex, isTaken: Occupies, seed: number): readonly BoulderPlacement[] => {
  const stones: BoulderPlacement[] = []
  for (let n = 0; WORLD.playMinX + n * LONE.stretch < WORLD.playMaxX; n++) for (const side of [-1, 1]) {
    const [from, random] = [WORLD.playMinX + n * LONE.stretch, randomOf(seed, n, side)]
    if (random() > LONE.perStretch) continue
    const place = findRoom(() => {
      const x = from + random() * LONE.stretch
      return [x, side * between(random, ...walkedAt(x, side)), between(random, ...LONE.small)]
    }, trees, isTaken)
    if (!place || isOnMountain(place[0], place[1])) continue
    stones.push(stoneAt(random, ...place))
    // Often a smaller one lies beside it.
    if (random() < LONE.beside) stones.push(stoneAt(random, place[0] + place[2] * 0.2, place[1] + between(random, -0.6, 0.6), place[2] * between(random, 0.4, 0.7)))
  }
  return stones
}
