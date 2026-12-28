import { fbm2 } from '../../core/noise'
import { between, createRandom, type Random } from '../../core/random'
import type { TreePlacement } from '../layout'
import type { Occupies } from '../spots'
import { openWeight, valleyWidth, WORLD } from '../stream'
import { terrainNormal } from '../terrain'
import { speciesIndex, SPECIES } from '../treeSkeleton'
import { chooseSpecies, footing, mixAt, SECTION, TreeIndex } from '../woods'
import { MOUNTAIN } from './mountain'
import { isBlocked, isOnLand, isOnMountain, isOpen } from './room'

/**
 * How many trees are tried on 100 square metres: as many as in the valley where the player walks, fewer where they only stand in the
 * picture, and the mountain is covered with them on all sides. `walked`, `last` and, behind the mountain, `behind`: up to these distances
 * from the axis of the world, metres.
 */
const FOREST = { near: 3.4, far: 1.5, mountain: 4.2, walked: 44, last: 108, behind: 138, wide: 130 } as const
/** Nothing grows out of a wall: the height of the normal of the steepest ground with trees. */
const STEEPEST = 0.68
/** Glades: patches of this size without trees, metres. */
const GLADE = { size: 24, below: -0.27 } as const
/** The meadow goes on behind the valley, metres from its axis. */
const MEADOW = { usual: 30, open: 14, share: 0.94 } as const
/** Room between trunks, metres. */
const APART = { big: 2.6, small: 1.3, tall: 12 } as const

const denseAt = (x: number, z: number): number => (isOnMountain(x, z) ? FOREST.mountain : Math.abs(z) < FOREST.walked ? FOREST.near : FOREST.far)
const sizeOf = (species: number, scale: number): number => (SPECIES[species]!.footprint + SPECIES[species]!.radius) * scale

const isGlade = (x: number, z: number, random: Random): boolean =>
  (!isOnMountain(x, z) && fbm2(x / GLADE.size - 11, z / GLADE.size + 5, 2) < GLADE.below)
  || (Math.abs(z) < MEADOW.usual + MEADOW.open * openWeight(x) && random() < openWeight(x) * MEADOW.share)

/** From the top of the mountain one looks over the hills behind it. */
const lastAt = (x: number, side: number): number => (side > 0 && Math.abs(x - MOUNTAIN.x) < FOREST.wide ? FOREST.behind : FOREST.last)

const seedling = (section: number, side: number, index: TreeIndex, isTaken: Occupies, random: Random): Omit<TreePlacement, 'id'> | null => {
  const x = (section + random()) * SECTION
  const z = side * between(random, valleyWidth(x, side), lastAt(x, side))
  if (random() * FOREST.mountain > denseAt(x, z)) return null
  const species = speciesIndex(chooseSpecies(mixAt(x, random), random()))
  const { name, height } = SPECIES[species]!
  const [shape, yaw, scale] = [random() < 0.5 ? 0 : 1, random() * Math.PI * 2, between(random, 0.8, 1.2)]
  const [leanX, leanZ] = [between(random, -1, 1) * 0.08, between(random, -1, 1) * 0.08]
  if (isGlade(x, z, random) || !index.isFree(x, z, height > APART.tall ? APART.big : APART.small) || isBlocked(x, z, sizeOf(species, scale), isTaken)) return null
  if (terrainNormal(x, z, 0.5)[1] < STEEPEST) return null
  return { species, shape, x, y: footing(name, x, z, scale), z, yaw, scale, leanX, leanZ }
}

/** Whether a tree of the forest along the stream has to go, because the land was shaped where it stands. */
const isInTheWay = ({ x, z, species, scale }: TreePlacement): boolean => isOnLand(x, z) && isOpen(x, z, sizeOf(species, scale))
export const standingOnLand = (trees: readonly TreePlacement[]): readonly TreePlacement[] => trees.filter((tree) => !isInTheWay(tree))

/** The forest on the land beside the valley, between the trees that stand there already. */
export const plantLand = (standing: readonly TreePlacement[], isTaken: Occupies, seed: number): readonly Omit<TreePlacement, 'id'>[] => {
  const index = new TreeIndex(standing)
  const grown: Omit<TreePlacement, 'id'>[] = []
  for (let section = Math.ceil((WORLD.farMinX + 8) / SECTION); (section + 1) * SECTION < WORLD.farMaxX - 8; section++) for (const side of [-1, 1]) {
    // Every section has its own numbers: a change in one place leaves all others as they are.
    const random = createRandom(seed + (section + 1000) * 15485863 + side)
    const tries = (SECTION * (lastAt((section + 0.5) * SECTION, side) - WORLD.valley) * FOREST.mountain) / 100
    for (let n = 0; n < tries; n++) {
      const tree = seedling(section, side, index, isTaken, random)
      if (!tree) continue
      grown.push(tree)
      index.add({ ...tree, id: -1 })
    }
  }
  return grown
}

/** New trees take over the numbers of those that had to go. All others keep theirs, and with them the look of their bark. */
export const numbered = (before: readonly TreePlacement[], standing: readonly TreePlacement[], grown: readonly Omit<TreePlacement, 'id'>[]): readonly TreePlacement[] => {
  const ids = new Set(standing.map(({ id }) => id))
  const freed = before.filter(({ id }) => !ids.has(id)).map(({ id }) => id)
  const all = [...standing, ...grown.map((tree, n) => ({ ...tree, id: freed[n] ?? before.length + n - freed.length }))]
  return all.toSorted((a, b) => a.id - b.id)
}
