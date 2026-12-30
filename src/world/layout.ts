import { createRandom } from '../core/random'
import { BOULDER_SIZE, movedAside } from './aside'
import { plantBushes } from './bushes'
import { isOnCliff } from './canyon'
import { crossings, makeWood } from './deadwood'
import { fallenBlocks, offTheWalls } from './fallenBlocks'
import { createFeeder, type Feeder } from './feeder'
import { scatterFinds } from './finds'
import type { ItemKind } from './kinds'
import { createLand } from './land'
import { besideThings, isOpen } from './land/room'
import { standingOnLand } from './land/trees'
import { scatterItems } from './looseItems'
import type { RootWall } from './rootWall'
import { createRuins, isClearOfRuins, plantRuins, type Ruins } from './ruins'
import { distanceToWalls } from './site'
import { createSpots, plantSpots, type Occupies, type Spots } from './spots'
import { roomFor } from './spots/room'
import { isFlooded } from './pools'
import { placeBoulders } from './stones'
import { zAt } from './stream'
import { SPECIES, type BranchNode } from './treeSkeleton'
import { plantTrees, TreeIndex } from './woods'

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

/** What the surface of old wood looks like. Without a name it goes by thickness and moss. */
export type WoodSkin = 'flaked' | 'bare' | 'rotten' | 'smooth' | 'clay' | 'earth' | 'turf'

/** `snag`: a dead tree that still stands, without its crown. */
export type WoodForm = 'bough' | 'snag' | 'stump' | 'trunk'

export interface FallenWood {
  readonly nodes: readonly BranchNode[]
  readonly moss: number
  /** Thin brush is only drawn; thick wood also collides and blocks water. */
  readonly solid: boolean
  readonly skin?: WoodSkin
  /** Lumps and dents, as a share of the thickness: earth between roots is not round. */
  readonly rough?: number
  /** What it was. People's planks and poles have no name. Only the picture asks: see `woodDetail.ts`. */
  readonly form?: WoodForm
  /** The earth between the roots of a torn-out tree. The picture shows this wall instead of the piece itself, and the roots that hold it. */
  readonly wall?: RootWall
  /** Which ends broke off and are full of splinters. */
  readonly torn?: readonly [first: boolean, last: boolean]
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
  /** What the places of the photos 3 to 11 have besides wood and trees. */
  readonly spots: Spots
  readonly feeder: Feeder
}

const SHOVEL_SPOTS: readonly (readonly [x: number, distance: number])[] = [[-41, -2.6], [-20.5, 2.2], [26.5, -4.4], [45.5, 3.6], [84.5, -4.2], [113, 3.4], [134, 7.2]]

/** The nearest free place to each planned spot. */
const placeShovelSpots = (trees: readonly TreePlacement[], boulders: readonly BoulderPlacement[]): readonly ShovelSpot[] =>
  SHOVEL_SPOTS.map(([x0, distance], n) => {
    const free = (x: number, z: number): boolean => trees.every((t) => Math.hypot(t.x - x, t.z - z) > 0.8) && boulders.every((b) => Math.hypot(b.x - x, b.z - z) > 1)
    const x = Array.from({ length: 24 }, (_, i) => x0 + (i % 2 ? 1 : -1) * i * 0.15).find((at) => free(at, zAt(at, distance))) ?? x0
    return { x, z: zAt(x, distance), yaw: n * 1.7 }
  })

/** The forest grew first: only what stands in the way of the ruins and the other places is taken out, everything else stays where it always was. */
const makeRoom = (trees: readonly TreePlacement[], isTaken: Occupies): readonly TreePlacement[] => {
  const left = trees.filter((tree) => isClearOfRuins(tree) && !isTaken(tree.x, tree.z, trunkSize(tree))).map((tree, id) => ({ ...tree, id }))
  const ruins = plantRuins(left.length)
  return [...left, ...ruins, ...plantSpots(left.length + ruins.length)]
}
const trunkSize = ({ species, scale }: TreePlacement): number => (SPECIES[species]!.footprint + SPECIES[species]!.radius * 1.5) * scale

/** Boulders closer to the tower than this would stand in its walls, metres. */
const BOULDER_ROOM = 0.8
export const createLayout = (seed = 7): Layout => {
  const trees = plantTrees(seed, crossings())
  const strewn = placeBoulders(trees, createRandom(seed + 1))
  const { ruins, wood } = createRuins()
  const { spots, wood: spotWood, isTaken: isSpot } = createSpots()
  const boulders = offTheWalls(strewn.filter(({ x, z, scale }) => distanceToWalls(x, z) > BOULDER_ROOM && !isSpot(x, z, scale * BOULDER_SIZE)))
  const [left, fallen] = [makeRoom(trees, isSpot), makeWood(createRandom(seed + 2))]
  const isTaken: Occupies = (x, z, size) => isSpot(x, z, size) || isOnCliff(x, z, size)
  const strewnItems = movedAside(scatterItems(trees, createRandom(seed + 3)), trees, boulders, isTaken)
  const items = [...strewnItems, ...scatterFinds(fallen, standingOnLand(left), strewnItems, isTaken, createRandom(seed + 4))]
  const shovelSpots = placeShovelSpots(trees, strewn)
  const land = createLand({ trees: left, boulders, items }, isTaken, seed)
  const [isCrossing, isOnWood, all] = [crossings(), roomFor([...fallen, ...land.wood]), [...items, ...land.items]]
  const besideThing = besideThings(all)
  const blocks = fallenBlocks(new TreeIndex(land.trees), (x, z, size) => isOnWood(x, z, size) || besideThing(x, z, size))
  const before = { trees: land.trees, boulders: [...boulders, ...land.boulders, ...blocks], items: all, shovelSpots }
  // Bushes know of everything else, and nothing else of them.
  const isFull: Occupies = (x, z, size) => isTaken(x, z, size) || isFlooded(x, z) || isOpen(x, z, size) || isOnWood(x, z, size) || isCrossing(x, z, size)
  const bushes = plantBushes({ ...before, isTaken: isFull }, seed + 5)
  // It stands where there was room, and nothing makes room for it: see `feeder/place.ts`.
  const feeder = createFeeder()
  // Its wood comes first. Physics takes solid things in the order in which they come, and with this one the log beside the start
  // finds the same hold as ever. With it at the end that log slips off its trunk, and slides through the first picture of the walk.
  return { ...before, trees: [...land.trees, ...bushes], ruins, spots, feeder, wood: [...feeder.wood, ...fallen, ...wood, ...spotWood, ...land.wood] }
}
