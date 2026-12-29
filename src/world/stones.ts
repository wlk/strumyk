import { lerp } from '../core/math'
import { between, type Random } from '../core/random'
import { BLOCKS, OLD_SHAPES, VARIANTS } from './kinds'
import type { BoulderPlacement, TreePlacement } from './layout'
import { extentOf } from './places'
import { bedHeight, gorgeWeight, halfWidth, SOURCE_X, WEIR, WORLD, zAt } from './stream'
import { MILL } from './structures'
import { terrainHeight } from './terrain'
import { TreeIndex } from './woods'

/** Half height of a stone per unit of scale, metres. */
const HALF_HEIGHT = 0.09

/** Puts a stone of a size somewhere: by its distance from the stream, or in `stoneAt` by plain x and z. */
type Place = (x: number, distance: number, scale: number, lift?: number) => BoulderPlacement

/** How high the middle of a stone lies that rests somewhere. */
export const restingAt = (x: number, z: number, scale: number): number => {
  // On a slope a stone rests on the lower side and digs into the upper one.
  const reach = 0.075 * scale
  const lowest = Math.min(...[[reach, 0], [-reach, 0], [0, reach], [0, -reach]].map(([dx, dz]) => terrainHeight(x + dx!, z + dz!)))
  return lerp(terrainHeight(x, z), lowest, 0.8) + 0.022 * scale
}
export const stoneAt = (random: Random, x: number, z: number, scale: number, lift = 0): BoulderPlacement =>
  ({ variant: Math.floor(random() * OLD_SHAPES.rock), x, z, y: restingAt(x, z, scale) + lift, yaw: random() * 6.28, scale })
const placer = (random: Random): Place => (x, distance, scale, lift = 0) => stoneAt(random, x, zAt(x, distance), scale, lift)

const PER_METRE = { gorge: 1.14, elsewhere: 0.17 } as const

/** Mossy blocks: many between rock walls, a few everywhere else. */
const scatter = (place: Place, random: Random): readonly BoulderPlacement[] => {
  const stones: BoulderPlacement[] = []
  for (let x = SOURCE_X + 4; x < WORLD.playMaxX; x += 1) {
    const steep = gorgeWeight(x)
    const at = x + random()
    const side = random() < 0.5 ? -1 : 1
    if (random() < steep * (PER_METRE.gorge - 1)) stones.push(place(x + random(), (halfWidth(x) * between(random, 0.75, 1.5) + random() ** 2 * 5) * -side, between(random, 1.7, 4)))
    if (random() < steep) stones.push(place(at, (halfWidth(at) * between(random, 0.75, 1.5) + random() ** 2 * 5) * side, between(random, 1.7, 5.2)))
    else if (random() < PER_METRE.elsewhere) stones.push(place(at, (halfWidth(at) + between(random, 0.5, 7)) * side, between(random, 1.5, 3.4)))
  }
  return stones
}

/** The water comes out between two blocks, below a third one. */
const spring = (place: Place): readonly BoulderPlacement[] => [
  place(SOURCE_X - 0.1, -1.0, 6.6), place(SOURCE_X - 0.25, 1.02, 6.2), place(SOURCE_X - 1.35, 0.1, 8.5, 0.15), place(SOURCE_X - 0.75, -0.1, 6, 0.95),
  place(SOURCE_X + 0.95, -1.15, 4.2), place(SOURCE_X + 1.1, 1.1, 3.6), place(SOURCE_X - 1.1, -2.1, 5.5, 0.2), place(SOURCE_X - 1.3, 2.2, 6, 0.1), place(SOURCE_X - 2.4, -0.9, 6.5, 0.3), place(SOURCE_X - 2.6, 1.2, 5.8, 0.2),
  place(SOURCE_X + 1.55, -0.55, 1.9), place(SOURCE_X + 1.62, 0.6, 1.7), place(SOURCE_X + 2.6, 0.75, 2.4), place(SOURCE_X + 3.1, -0.8, 2.8), place(SOURCE_X + 2.2, -0.45, 1.3),
]

/** The high fall: blocks beside and below it. */
const highFall = (place: Place): readonly BoulderPlacement[] => [
  place(-298.3, -1.25, 6.5), place(-298.1, 1.3, 7.2), place(-296.9, -1.7, 5), place(-296.4, 1.75, 4.6), place(-295.2, -1.2, 3.2), place(-294.6, 0.9, 2.6), place(-297.2, 2.7, 6), place(-298.8, -2.6, 7),
]

/** A labyrinth of blocks; the stream winds between them. */
const field = (place: Place, random: Random): readonly BoulderPlacement[] => {
  const [from, to] = extentOf('boulders')
  return Array.from({ length: 96 }, () => {
    const big = random() < 0.4
    return place(between(random, from, to), between(random, -1, 1) * (big ? 7.5 : 5), big ? between(random, 5, 9.5) : between(random, 2, 4.5))
  }).filter(({ x }) => Math.abs(x - STEPPING) > 1.6)
}
const STEPPING = 404

/** Flat stones to cross the water on. */
const steppingStones = (place: Place): readonly BoulderPlacement[] =>
  [-1.5, -0.92, -0.32, 0.3, 0.9, 1.5].map((distance, n) => place(STEPPING + (n % 2 ? 0.1 : -0.08), distance, 2.9, Math.max(0, bedHeight(STEPPING) + 0.02 - terrainHeight(STEPPING, zAt(STEPPING, distance)))))

/** Height of a course and length of a block, metres. */
const COURSE = 0.31
const BLOCK = 0.49
/** Dry stone wall between two points: courses of blocks, some of them fallen off. */
const wall = ([x0, d0]: readonly [number, number], [x1, d1]: readonly [number, number], height: (t: number) => number, random: Random): readonly BoulderPlacement[] => {
  const length = Math.hypot(x1 - x0, d1 - d0)
  const count = Math.round(length / BLOCK)
  return Array.from({ length: count + 1 }, (_, n) => n).flatMap((n) => {
    const t = n / count
    return Array.from({ length: Math.max(1, Math.round((height(t) + between(random, -0.2, 0.2)) / COURSE)) }, (__, course): BoulderPlacement => {
      // Every other course is shifted by half a block, as masons do it.
      const along = Math.min(1, Math.max(0, t + ((course % 2) * BLOCK * 0.5) / length))
      const x = x0 + (x1 - x0) * along + between(random, -0.015, 0.015)
      const z = zAt(x0 + (x1 - x0) * along, d0 + (d1 - d0) * along) + between(random, -0.015, 0.015)
      return {
        variant: VARIANTS.rock + Math.floor(random() * BLOCKS), x, z, y: terrainHeight(x, z) + 0.09 + course * COURSE,
        yaw: Math.atan2(-(d1 - d0), x1 - x0) + between(random, -0.05, 0.05) + (random() < 0.5 ? Math.PI : 0), scale: between(random, 1.84, 2),
      }
    })
  })
}

/** Ruin of a water mill and its weir. The gap in the weir can be closed with a few stones. */
const mill = (place: Place, random: Random): readonly BoulderPlacement[] => {
  const { from, to, reach: [near, far] } = MILL
  const ruined = (low: number, high: number, wave: number) => (t: number): number => low + (high - low) * (0.5 + 0.5 * Math.sin(t * wave + low * 5))
  const door = from + 4.1
  return [
    ...wall([from, near], [door, near], ruined(0.9, 2.1, 4), random), ...wall([door + 1.2, near], [to, near], ruined(0.5, 1.7, 5), random),
    ...wall([to, near + 0.4], [to, far], ruined(0.3, 1.5, 3), random), ...wall([from, near + 0.4], [from, far], ruined(1, 2.3, 2.5), random), ...wall([from + 0.4, far], [to - 0.4, far], ruined(0.3, 1.1, 7), random),
    ...[-1, 1].flatMap((side) => Array.from({ length: 7 }, (_, n) => place(WEIR.x + between(random, -0.06, 0.06), side * (WEIR.gap + 0.36 + n * 0.4), between(random, 2.2, 2.8), -HALF_HEIGHT))),
    ...Array.from({ length: 12 }, () => place(between(random, from - 2, to + 2), between(random, near - 1.2, far + 2.5), between(random, 1.4, 2.4))),
  ]
}

export const placeBoulders = (trees: readonly TreePlacement[], random: Random): readonly BoulderPlacement[] => {
  const place = placer(random)
  const index = new TreeIndex(trees)
  const loose = [...scatter(place, random), ...field(place, random)].filter((b) => index.isFree(b.x, b.z, 0.35 + b.scale * 0.14))
  return [...loose, ...spring(place), ...highFall(place), ...steppingStones(place), ...mill(place, random)]
}
