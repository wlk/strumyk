import { between, createRandom, type Random } from '../../core/random'
import { VARIANTS, type ItemKind } from '../kinds'
import type { ItemSpawn } from '../layout'
import { slopeAt } from '../looseItems'
import type { Occupies } from '../spots'
import { WORLD } from '../stream'
import { wholeHeight } from '../terrain'
import type { TreeIndex } from '../woods'
import { BROW, fromTop, MOUNTAIN } from './mountain'
import { isBlocked, randomOf, walkedAt } from './room'

type Thing = Omit<ItemSpawn, 'id'>
type Plan = Readonly<{ dense: number; scale: readonly [number, number]; room: number; steepest: number }>
/**
 * Number on every ten metres of each side of the valley, scale, and room to the next tree, metres. Fewer than beside the stream: there one
 * looks down more often. `steepest`: rise per metre up to which it comes to rest. The ground here has no small bumps that would hold it: on
 * steeper slopes everything rolled down as soon as the player came near, or crept for ever.
 */
const PLANS: Readonly<Partial<Record<ItemKind, Plan>>> = {
  rock: { dense: 2.2, scale: [0.62, 1.5], room: 0.5, steepest: 0.12 }, stick: { dense: 2.6, scale: [0.75, 1.25], room: 0.5, steepest: 0.13 },
  branch: { dense: 0.7, scale: [0.8, 1.15], room: 1.1, steepest: 0.18 }, log: { dense: 0.6, scale: [0.9, 1.12], room: 1.2, steepest: 0.09 },
}
/** What rolls a little must not come to the edge of a slope: at these distances around it, metres, the ground may go down this many times as steeply. */
const AROUND = { away: [1.2, 2.5], turns: [0, 1, 2, 3, 4, 5, 6, 7].map((n) => (n / 4) * Math.PI), steeper: 1.6 } as const
const isCalm = (x: number, z: number, steepest: number): boolean => {
  if (slopeAt(wholeHeight, x, z) > steepest) return false
  const height = wholeHeight(x, z)
  return AROUND.away.every((away) => AROUND.turns.every((turn) => height - wholeHeight(x + Math.cos(turn) * away, z + Math.sin(turn) * away) <= away * steepest * AROUND.steeper))
}
/**
 * What is long comes to rest along the slope. Across it a log rolls on for ever, a few centimetres per second. It `differs` from the
 * way down by up to so much, radians, and on ground that is more `level` than this rise per metre it lies in any direction.
 */
const ALONG = { reach: 0.9, differs: 0.12, level: 0.012 } as const
const turnAt = (kind: ItemKind, x: number, z: number, random: Random): number => {
  const any = random() * Math.PI * 2
  const { reach, differs, level } = ALONG
  const [dx, dz] = [wholeHeight(x + reach, z) - wholeHeight(x - reach, z), wholeHeight(x, z + reach) - wholeHeight(x, z - reach)]
  if (kind === 'rock' || Math.hypot(dx, dz) < level * 2 * reach) return any
  // Either end of it may be the lower one.
  return Math.atan2(dz, -dx) + (any > Math.PI ? Math.PI : 0) + ((any % Math.PI) / Math.PI - 0.5) * 2 * differs
}
const SECTION = 10
const TRIES = 60

/**
 * On the top of the mountain, along the edge above the stream, lies what one can kick or push down. `wide`: how far to both sides of the
 * direction of the stream, radians; `rocks`, `heavy` and `logs`: how far from the middle, metres. Behind them comes the edge. A heavy rock
 * moves a hand's breadth with a kick, so it lies close to it.
 */
const TOP = { wide: 1.15, rocks: [4, 5.5], heavy: [5.4, 5.8], logs: [4.8, 5.3], apart: 0.6, tries: 400 } as const
/** Rocks of this scale and more are heavy. */
const HEAVY = 1.15
/** So far to both sides of its middle nothing lies in front of a log, metres: it would be held up. */
const WAY_OF_LOG = 0.95
/** Rocks that roll: from ones that fly off a boot to ones that need a push. Shapes and scales. */
const TOP_ROCKS: readonly (readonly [variant: number, scale: number])[] = [
  [7, 1.5], [9, 1.4], [1, 1.35], [7, 1.35], [9, 1.2], [7, 1.1], [9, 1.05], [0, 1], [9, 0.95], [3, 0.9], [7, 0.9], [5, 0.85], [7, 0.8], [1, 0.8], [9, 0.75],
]
/** Logs that a boot can move. They lie across the way down, so that they roll and do not slide. */
const TOP_LOGS: readonly (readonly [variant: number, scale: number])[] = [[0, 1], [6, 1.1], [1, 1], [0, 1.1], [6, 0.95]]

const isApart = (things: readonly Thing[], x: number, z: number, room: number): boolean => things.every((other) => Math.hypot(other.x - x, other.z - z) > room)
/** Whether something at x, z lies between a log on the top and the edge. */
const isBefore = ({ x: logX, z: logZ }: Thing, x: number, z: number): boolean => {
  const away = fromTop(logX, logZ)
  const [outX, outZ] = [(logX - MOUNTAIN.x) / away, (logZ - MOUNTAIN.z) / away]
  const [ahead, aside] = [(x - logX) * outX + (z - logZ) * outZ, Math.abs((x - logX) * outZ - (z - logZ) * outX)]
  return ahead > 0 && aside < WAY_OF_LOG
}

const layOnTop = (isTaken: Occupies, random: Random): readonly Thing[] => {
  const things: Thing[] = []
  const lay = (kind: 'log' | 'rock', [variant, scale]: readonly [number, number], room: number, edge: readonly [number, number]): void => {
    for (let tries = 0; tries < TOP.tries; tries++) {
      const [turn, away] = [BROW.turn + between(random, -TOP.wide, TOP.wide), between(random, ...edge)]
      const [x, z] = [MOUNTAIN.x + Math.cos(turn) * away, MOUNTAIN.z + Math.sin(turn) * away]
      if (isTaken(x, z, room / 2) || !isApart(things, x, z, room) || things.some((other) => other.kind === 'log' && isBefore(other, x, z))) continue
      things.push({ kind, variant, scale, x, z, yaw: kind === 'log' ? Math.atan2(-Math.cos(turn), -Math.sin(turn)) + between(random, -0.2, 0.2) : random() * Math.PI * 2 })
      return
    }
  }
  for (const log of TOP_LOGS) lay('log', log, WAY_OF_LOG * 1.7, TOP.logs)
  for (const rock of TOP_ROCKS) lay('rock', rock, TOP.apart, rock[1] >= HEAVY ? TOP.heavy : TOP.rocks)
  return things
}

/** Loose things on the land beside the valley, and on the top of the mountain. */
export const strewLand = (trees: TreeIndex, isTaken: Occupies, seed: number): readonly Thing[] => {
  const things: Thing[] = [...layOnTop(isTaken, createRandom(seed))]
  const begin = WORLD.playMinX + 4
  for (let n = 0; begin + (n + 1) * SECTION < WORLD.playMaxX - 4; n++) for (const side of [-1, 1]) {
    const [from, random] = [begin + n * SECTION, randomOf(seed, n, side)]
    for (const [kind, { dense, scale, room, steepest }] of Object.entries(PLANS) as [ItemKind, Plan][]) {
      const wanted = Math.floor(dense + random())
      const here: Thing[] = []
      for (let tries = 0; here.length < wanted && tries < TRIES; tries++) {
        const x = from + random() * SECTION
        const z = side * between(random, ...walkedAt(x, side))
        if (isBlocked(x, z, room / 2, isTaken) || !trees.isFree(x, z, room) || !isCalm(x, z, steepest) || !isApart(here, x, z, room)) continue
        here.push({ kind, variant: Math.floor(random() * VARIANTS[kind]), x, z, yaw: turnAt(kind, x, z, random), scale: between(random, ...scale) })
      }
      things.push(...here)
    }
  }
  return things
}
