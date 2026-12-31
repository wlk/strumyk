import { between, pick, type Random } from '../core/random'
import { lerp, steepness } from '../core/math'
import { LOG_SIZES, OLD_SHAPES, VARIANTS, type ItemKind } from './kinds'
import type { ItemSpawn, TreePlacement } from './layout'
import type { Height } from './site'
import { halfWidth, SOURCE_X, streamDistance, WORLD, zAt } from './stream'
import { strewnGround, unshapedHeight } from './terrain'
import { TreeIndex } from './woods'

interface ItemPlan {
  readonly kind: ItemKind
  /** Number on every ten metres of the stream. */
  readonly dense: number
  readonly reach: readonly [number, number]
  readonly scale: readonly [number, number]
  /** Room to the next tree, metres. */
  readonly room: number
  /** Steepest ground on which it stays, rise per run. */
  readonly steepest?: number
}
const ITEM_PLANS: readonly ItemPlan[] = [
  { kind: 'rock', dense: 6.7, reach: [0.2, 3.4], scale: [0.62, 1.5], room: 0.5, steepest: 0.5 },
  { kind: 'stick', dense: 5.6, reach: [0.6, 6], scale: [0.75, 1.25], room: 0.5, steepest: 0.6 },
  { kind: 'branch', dense: 1.4, reach: [1.4, 6], scale: [0.8, 1.15], room: 1.1, steepest: 0.45 },
  { kind: 'log', dense: 0.9, reach: [1.2, 7], scale: [0.9, 1.12], room: 1.2, steepest: 0.22 },
]
const steepestOf = (kind: ItemKind): number => ITEM_PLANS.find((plan) => plan.kind === kind)?.steepest ?? Infinity
/** Where new shapes may lie: ground on which even a round stone stays, rise per run, and room to water and photo logs, metres. */
const CALM = { steepest: 0.25, shore: 0.3, room: 2.5 } as const
/** The same as a table. */
export const STEEPEST: Readonly<Record<ItemKind, number>> = {
  rock: steepestOf('rock'), stick: steepestOf('stick'), branch: steepestOf('branch'), log: steepestOf('log'), shovel: Infinity,
  bark: CALM.steepest, fungus: CALM.steepest, moss: CALM.steepest,
}
/** Half of the stretch over which the slope counts, metres. */
const LIE = 0.9

export const slopeAt = (height: Height, x: number, z: number): number => steepness(height, x, z, LIE)

const SECTION = 10

/**
 * Logs that belong to the photos: from x, distance to x, distance. The third one lies on a slope of 29 degrees and points down it. Across the
 * slope it rolled, and only chance held it: with a tree less in the forest it slid through the first picture of the walk.
 */
const PLACED_LOGS: readonly (readonly [number, number, number, number])[] = [
  [29.6, 1.5, 31.2, 2.9], [16.4, 5.6, 18.2, 5.5], [19, 5, 19.6, 6.6], [12.6, 0.75, 14.3, 1.5], [7.4, -4.6, 9.2, -3.8], [68, 1.7, 69.7, 2.5], [78.2, 7, 80, 8.6],
  // Old wood in the shallow stream of location 2.
  [65.2, -0.7, 66.9, 0.35], [63.6, 0.2, 64.8, -0.15], [-38.5, -2.2, -36.6, -0.9],
]

/** This share of the things there has a new shape. All others are what they always were. */
const NEW_SHARE = 0.4

/** Whatever lies here stays, and holds nothing else. */
export const isCalm = (x: number, z: number): boolean =>
  Math.abs(streamDistance(x, z)) > halfWidth(x) + CALM.shore && slopeAt(strewnGround, x, z) < CALM.steepest
  // The logs of the photos lie on slopes, and what is beside them may be all that holds them.
  && PLACED_LOGS.every(([x0, d0, x1, d1]) => Math.hypot(x - (x0 + x1) / 2, z - (zAt(x0, d0) + zAt(x1, d1)) / 2) > CALM.room)

const shapeOf = (kind: ItemKind, roll: number, x: number, z: number): number => {
  const old = roll * OLD_SHAPES[kind]
  const rest = (old % 1) / NEW_SHARE
  return rest < 1 && VARIANTS[kind] > OLD_SHAPES[kind] && isCalm(x, z) ? OLD_SHAPES[kind] + Math.floor(rest * (VARIANTS[kind] - OLD_SHAPES[kind])) : Math.floor(old)
}

const placeLog = (id: number, [x0, d0, x1, d1]: readonly [number, number, number, number]): ItemSpawn => {
  const [z0, z1] = [zAt(x0, d0), zAt(x1, d1)]
  const length = Math.hypot(x1 - x0, z1 - z0)
  const variant = LOG_SIZES.slice(0, OLD_SHAPES.log).reduce((best, [size], n) => (Math.abs(size - length) < Math.abs(LOG_SIZES[best]![0] - length) ? n : best), 0)
  return { id, kind: 'log', variant, x: (x0 + x1) / 2, z: (z0 + z1) / 2, yaw: Math.atan2(z0 - z1, x1 - x0), scale: length / LOG_SIZES[variant]![0] }
}

export const scatterItems = (trees: readonly TreePlacement[], random: Random): readonly ItemSpawn[] => {
  const index = new TreeIndex(trees)
  const items: ItemSpawn[] = PLACED_LOGS.map((log, id) => placeLog(id, log))
  for (let from = SOURCE_X + 3; from < WORLD.playMaxX - 4; from += SECTION) for (const { kind, dense, reach, scale, room, steepest = Infinity } of ITEM_PLANS) {
    const wanted = Math.floor(dense + random())
    for (let placed = 0, tries = 0; placed < wanted && tries < 60; tries++) {
      const x = from + random() * SECTION
      const aside = lerp(reach[0], reach[1], random() ** 1.4)
      // Where the water is wide, things lie along the shore.
      const distance = kind === 'rock' && random() < 0.3 ? aside : aside + Math.max(0, halfWidth(x) - 1.3)
      const z = zAt(x, distance * (random() < 0.5 ? -1 : 1))
      if (!index.isFree(x, z, room) || (steepest < Infinity && slopeAt(unshapedHeight, x, z) > steepest)) continue
      items.push({
        id: items.length, kind, variant: shapeOf(kind, random(), x, z), x, z,
        yaw: pick(random, [0, 1.3, 2.2, 3.6, 4.4, 5.5]) + between(random, -0.5, 0.5), scale: between(random, ...scale),
      })
      placed++
    }
  }
  return items
}
