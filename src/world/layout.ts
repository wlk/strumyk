import { createRandom } from '../core/random'
import { crossings, makeWood } from './deadwood'
import { scatterFinds } from './finds'
import type { ItemKind } from './kinds'
import { scatterItems } from './looseItems'
import { createRuins, isClearOfRuins, plantRuins, type Ruins } from './ruins'
import { distanceToWalls } from './site'
import { placeBoulders } from './stones'
import { zAt } from './stream'
import type { BranchNode } from './treeSkeleton'
import { plantTrees } from './woods'

export type { ItemKind }

export interface TreePlacement {
  readonly id: number
  readonly species: number
  /** Which of the grown shapes of the species to use. */
  readonly shape: number
  readonly x: number
  readonly y: number
  readonly z: number
  readonly yaw: number
  readonly scale: number
  /** Tilt of the whole tree toward +x and +z, radians. */
  readonly leanX: number
  readonly leanZ: number
}

export interface FallenWood {
  readonly nodes: readonly BranchNode[]
  readonly moss: number
  /** Thin brush is only drawn; thick wood also collides and blocks water. */
  readonly solid: boolean
}

export interface ItemSpawn {
  readonly id: number
  readonly kind: ItemKind
  readonly variant: number
  readonly x: number
  readonly z: number
  readonly yaw: number
  readonly scale: number
}

/** Big rock that nobody can move. */
export interface BoulderPlacement {
  readonly variant: number
  readonly x: number
  readonly y: number
  readonly z: number
  readonly yaw: number
  readonly scale: number
}

/** Where somebody may have left the shovel. */
export interface ShovelSpot { readonly x: number; readonly z: number; readonly yaw: number }

export interface Layout {
  readonly boulders: readonly BoulderPlacement[]
  readonly shovelSpots: readonly ShovelSpot[]
  readonly trees: readonly TreePlacement[]
  readonly wood: readonly FallenWood[]
  readonly items: readonly ItemSpawn[]
  readonly ruins: Ruins
}

const SHOVEL_SPOTS: readonly (readonly [x: number, distance: number])[] = [[-41, -2.6], [-20.5, 2.2], [26.5, -4.4], [45.5, 3.6], [84.5, -4.2], [113, 3.4], [134, 7.2]]

/** The nearest free place to each planned spot. */
const placeShovelSpots = (trees: readonly TreePlacement[], boulders: readonly BoulderPlacement[]): readonly ShovelSpot[] =>
  SHOVEL_SPOTS.map(([x0, distance], n) => {
    const free = (x: number, z: number): boolean => trees.every((t) => Math.hypot(t.x - x, t.z - z) > 0.8) && boulders.every((b) => Math.hypot(b.x - x, b.z - z) > 1)
    const x = Array.from({ length: 24 }, (_, i) => x0 + (i % 2 ? 1 : -1) * i * 0.15).find((at) => free(at, zAt(at, distance))) ?? x0
    return { x, z: zAt(x, distance), yaw: n * 1.7 }
  })

/** The forest grew first: only what stands in the way of the ruins is taken out, everything else stays where it always was. */
const makeRoom = (trees: readonly TreePlacement[]): readonly TreePlacement[] => {
  const left = trees.filter(isClearOfRuins).map((tree, id) => ({ ...tree, id }))
  return [...left, ...plantRuins(left.length)]
}

/** Boulders closer to the tower than this would stand in its walls, metres. */
const BOULDER_ROOM = 0.8

export const createLayout = (seed = 7): Layout => {
  const trees = plantTrees(seed, crossings())
  const boulders = placeBoulders(trees, createRandom(seed + 1))
  const { ruins, wood } = createRuins()
  const left = makeRoom(trees)
  const [fallen, items] = [makeWood(createRandom(seed + 2)), scatterItems(trees, createRandom(seed + 3))]
  return {
    trees: left, wood: [...fallen, ...wood], items: [...items, ...scatterFinds(fallen, left, createRandom(seed + 4), items.length)],
    boulders: boulders.filter(({ x, z }) => distanceToWalls(x, z) > BOULDER_ROOM), shovelSpots: placeShovelSpots(trees, boulders), ruins,
  }
}
