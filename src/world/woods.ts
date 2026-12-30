import { between, createRandom, type Random } from '../core/random'
import { fbm2 } from '../core/noise'
import type { TreePlacement } from './layout'
import { extentOf, START, type PlaceName } from './places'
import { fenWeight, halfWidth, openWeight, ravineWeight, streamDistance, treeDensity, WORLD, zAt } from './stream'
import { terrainHeight } from './terrain'
import { SHAPES_PER_SPECIES, speciesIndex, SPECIES } from './treeSkeleton'

type HeroTree = readonly [species: string, x: number, distance: number, scale: number, leanX: number, leanZ: number, yaw: number]

/** Trees recognisable in the photos. Distances are from the stream centre, + is the right bank. */
const HERO_TREES: readonly HeroTree[] = [
  // Location 1, looking downstream: two trunks on the right bank, lime cluster on the left.
  ['alder', 14.4, 1.75, 1, -0.06, -0.17, 0.4],
  ['lime', 15.9, 2.75, 1, 0.02, 0.02, 2.1],
  ['limeCluster', 21.8, -2.2, 1.1, 0, 0.02, 1.2],
  ['sapling', 12.2, -2.7, 0.8, 0, 0.05, 0.3],
  ['pole', 17.4, -1.75, 0.8, 0.12, 0.5, 5],
  ['hornbeam', 20.6, 4.9, 0.75, -0.1, -0.75, 1.9],
  // Location 1, further down: hazels beside the log that crosses the stream.
  ['hazel', 31.4, -1.7, 1, 0.1, 0.12, 0],
  ['hazel', 33.9, -2.0, 0.9, 0.18, 0.1, 2],
  ['pole', 36.4, -2.5, 0.9, 0.1, 0.35, 1],
  // Location 2: leaning pair with mossy feet, crooked dark tree, big oaks past the bend.
  ['crooked', 64.0, -1.75, 1.1, 0.24, 0.12, 0.7],
  ['oak', 62.0, -4.7, 1.05, -0.16, -0.1, 3],
  ['oak', 63.0, -5.6, 1, -0.02, 0, 4.1],
  ['sapling', 64.9, -3.7, 0.9, 0, 0, 2],
  ['oak', 70.2, 2.6, 1.05, -0.2, 0.03, 5.1],
  ['oak', 72.6, 4.9, 1.15, 0, 0, 0.9],
  ['lime', 71.4, 3.5, 0.9, -0.05, 0.02, 1.7],
  ['hornbeam', 78, -3.1, 1.2, 0.03, 0.05, 0.2],
  ['sapling', 75.2, 2.9, 1, 0, 0, 5],
  ['sapling', 57.8, -2.4, 0.85, 0, 0, 1],
  // Fen near the source, and a lone oak in the meadow.
  ['alder', -428, 1.5, 1.1, 0.05, -0.12, 0.3], ['alder', -407, -1.6, 1, -0.08, 0.14, 2], ['alder', -389, 1.4, 1.15, 0.1, -0.1, 4], ['crooked', -371, -1.7, 1.1, 0.1, 0.24, 1],
  ['oak', 219, 7.4, 1.5, 0, -0.04, 0.8],
  // On the islands.
  ['alder', 452.5, 0.2, 0.95, 0.04, 0.1, 1], ['sapling', 468, -0.5, 1.1, 0, 0, 2], ['alder', 481, 0.4, 1.05, -0.06, -0.08, 3], ['hazel', 486.5, 0.5, 1, 0, 0, 0], ['crooked', 507, 0.1, 1, 0.12, -0.2, 5], ['oak', 634.5, 3.3, 0.85, 0, 0, 2],
]

/** They have the first numbers. */
export const isHero = (id: number): boolean => id < HERO_TREES.length

type Mix = readonly (readonly [species: string, share: number])[]
const MIX: Record<'ravine' | 'plain' | 'fen' | 'old', Mix> = {
  ravine: [['lime', 0.17], ['alder', 0.17], ['oak', 0.1], ['hornbeam', 0.18], ['pole', 0.24], ['sapling', 0.15], ['hazel', 0.08], ['limeCluster', 0.03]],
  plain: [['oak', 0.2], ['alder', 0.13], ['hornbeam', 0.18], ['beech', 0.14], ['crooked', 0.05], ['pole', 0.2], ['sapling', 0.15], ['hazel', 0.07]],
  fen: [['alder', 0.46], ['pole', 0.12], ['crooked', 0.14], ['hazel', 0.14], ['sapling', 0.14]],
  old: [['oak', 0.42], ['beech', 0.4], ['lime', 0.12], ['sapling', 0.06]],
}
const OLD_FOREST: PlaceName = 'oldForest'

export const chooseSpecies = (mix: Mix, roll: number): string => {
  let left = roll * mix.reduce((sum, [, share]) => sum + share, 0)
  for (const [name, share] of mix) if ((left -= share) <= 0) return name
  return mix[0]![0]
}

/** Lowest ground under the foot of a tree, so nothing hangs in the air on a slope. */
export const footing = (name: string, x: number, z: number, scale: number): number => {
  const species = SPECIES[speciesIndex(name)]!
  const reach = (species.footprint + species.radius * 1.3) * scale
  return Math.min(...[[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].map(([a, b]) => terrainHeight(x + a! * reach, z + b! * reach))) - 0.03
}

const placeTree = (id: number, [name, x, distance, scale, leanX, leanZ, yaw]: HeroTree): TreePlacement => {
  const z = zAt(x, distance)
  return { id, species: speciesIndex(name), shape: id % SHAPES_PER_SPECIES, x, y: footing(name, x, z, scale), z, yaw, scale, leanX, leanZ }
}

/** Whether something of this size would stand in the way of a trunk, a bridge or a wall. */
export type Occupied = (x: number, z: number, size: number) => boolean

/** Trees are looked up by stretches of this length, metres. */
const CELL = 8

/** Finds trees by place without going through all of them. */
export class TreeIndex {
  private readonly cells = new Map<number, TreePlacement[]>()

  constructor(trees: readonly TreePlacement[] = []) { trees.forEach((tree) => this.add(tree)) }

  add(tree: TreePlacement): void {
    const cell = Math.floor(tree.x / CELL)
    const known = this.cells.get(cell)
    if (known) known.push(tree)
    else this.cells.set(cell, [tree])
  }

  /** Trees between these places along the stream. */
  between(from: number, to: number): readonly TreePlacement[] {
    const found: TreePlacement[] = []
    for (let cell = Math.floor(from / CELL); cell <= Math.floor(to / CELL); cell++) found.push(...(this.cells.get(cell) ?? []))
    return found
  }

  isFree(x: number, z: number, room: number): boolean {
    for (let cell = Math.floor((x - room) / CELL); cell <= Math.floor((x + room) / CELL); cell++) {
      if (this.cells.get(cell)?.some((t) => (t.x - x) ** 2 + (t.z - z) ** 2 < room * room)) return false
    }
    return true
  }
}

/** Nothing grows right in front of the player's eyes at the start, metres. */
const FREE_START = 2.6
export const SECTION = 16
const PER_SECTION = 72
/** Clearings are bare up to this far from the stream; behind that the forest goes on. */
const CLEARING = { near: 14, open: 12 } as const

/** What grows together at a place along the stream. */
export const mixAt = (x: number, random: Random): Mix => {
  const [from, to] = extentOf(OLD_FOREST)
  if (x > from && x < to) return MIX.old
  if (random() < fenWeight(x) * 0.8) return MIX.fen
  return MIX[random() < ravineWeight(x) ? 'ravine' : 'plain']
}

/** One try to grow a tree in a section. */
const seedling = (section: number, id: number, index: TreeIndex, occupied: Occupied, random: Random): TreePlacement | 'clearing' | null => {
  const x = (section + random()) * SECTION
  // More trees near the path the player walks.
  const z = (random() < 0.5 ? 26 : 56) * between(random, -1, 1)
  const distance = Math.abs(streamDistance(x, z))
  const mix = mixAt(x, random)
  const species = SPECIES[speciesIndex(chooseSpecies(mix, random()))]!
  const big = species.height > 12
  if (distance < halfWidth(x) + (big ? 1.5 : 0.8)) return null
  if (Math.hypot(x - START.x, z - zAt(START.x, START.distance)) < FREE_START) return null
  if (fbm2(x * 0.09, z * 0.09, 2) < -0.24 && distance < 14) return null // small clearings
  if (distance < CLEARING.near + CLEARING.open * openWeight(x) && random() > treeDensity(x)) return 'clearing'
  const old = mix === MIX.old && big && distance < 24
  if (!index.isFree(x, z, old ? 5 : big ? 2.4 : 1.2)) return null
  const shape = random() < 0.5 ? 0 : 1
  const yaw = random() * Math.PI * 2
  const scale = old ? between(random, 1.35, 1.9) : between(random, 0.78, 1.18)
  const [leanX, leanZ] = [between(random, -1, 1) * 0.09, between(random, -1, 1) * 0.09]
  if (occupied(x, z, (species.footprint + species.radius) * scale)) return null
  return { id, species: speciesIndex(species.name), shape, x, y: footing(species.name, x, z, scale), z, yaw, scale, leanX, leanZ }
}

export const plantTrees = (seed: number, occupied: Occupied): readonly TreePlacement[] => {
  const trees = HERO_TREES.map((hero, id) => placeTree(id, hero))
  const index = new TreeIndex(trees)
  for (let section = Math.ceil((WORLD.farMinX + 8) / SECTION); (section + 1) * SECTION < WORLD.farMaxX - 8; section++) {
    // Every section has its own numbers: a change in one place leaves all others as they are.
    const random = createRandom(seed * 7919 + (section + 1000) * 104729)
    for (let tries = 0, grown = 0; tries < PER_SECTION * 14 && grown < PER_SECTION; tries++) {
      const tree = seedling(section, trees.length, index, occupied, random)
      if (!tree) continue
      grown++
      if (tree === 'clearing') continue
      trees.push(tree)
      index.add(tree)
    }
  }
  return trees
}
