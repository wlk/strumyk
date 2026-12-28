import { smoothstep } from '../core/math'
import { between, createRandom, type Random } from '../core/random'
import { BOULDER_SIZE } from './aside'
import { MOUNTAIN } from './land/mountain'
import type { BoulderPlacement, ItemSpawn, TreePlacement } from './layout'
import { mireAt } from './mires'
import { nicheAt, type Niche } from './niche'
import { distanceToWalls, onTrail } from './site'
import type { Occupies } from './spots'
import { halfWidth, meadowWeight, streamDistance, WORLD, zAt } from './stream'
import { terrainHeight, terrainNormal } from './terrain'
import { SPECIES, speciesIndex } from './treeSkeleton'
import { footing, TreeIndex } from './woods'

export type BushName = 'bramble' | 'dogwood' | 'elder' | 'hawthorn' | 'juniper'

interface BushPlan {
  /** How well it grows at a place, 0..1. */
  readonly likes: (place: Niche) => number
  /** Plants that stand together, and how far from each other, metres. */
  readonly group: readonly [number, number]
  readonly apart: number
  readonly scale: readonly [number, number]
  /** Lies on the ground like a cushion, so it tilts with the slope. All others stand upright. */
  readonly lies?: boolean
}

const above = (from: number, to: number, value: number): number => smoothstep(from, to, value)
const below = (from: number, to: number, value: number): number => 1 - smoothstep(from, to, value)

/** Bushes as they grow in the woods and along the streams of central Poland. */
export const BUSHES: Readonly<Record<BushName, BushPlan>> = {
  // Canes creep out of the shade into every glade, but not into the wet.
  bramble: { likes: ({ wet, light }) => above(0.25, 0.8, light) * below(0.6, 0.85, wet) * 0.55, group: [2, 5], apart: 1.35, scale: [0.8, 1.25], lies: true },
  // Along the water, where it does not mind to stand in it for a while.
  dogwood: { likes: ({ wet, light, away }) => above(0.4, 0.75, wet) * below(3, 9, away) * (0.35 + 0.65 * light), group: [2, 5], apart: 1.25, scale: [0.72, 1.2] },
  // Rich moist ground, also in half shade.
  elder: { likes: ({ wet, light, steep }) => above(0.1, 0.3, wet) * below(0.75, 0.95, wet) * (0.45 + 0.45 * light) * below(0.4, 0.7, steep), group: [1, 2], apart: 2.4, scale: [0.72, 1.12] },
  // At the edges of glades. Deer keep it low.
  hawthorn: { likes: ({ wet, light }) => above(0.15, 0.7, light) * below(0.45, 0.8, wet) * 0.35, group: [1, 3], apart: 2.3, scale: [0.68, 1.12] },
  // Poor dry slopes, high above the water. A few of them are enough in a forest that loses its leaves.
  juniper: { likes: ({ wet, light, away }) => below(0.06, 0.22, wet) * above(5, 11, away) * (0.08 + 0.22 * light), group: [2, 5], apart: 1.5, scale: [0.55, 1.15] },
}
const NAMES = Object.keys(BUSHES) as readonly BushName[]

/** At most one group grows in each square of this side, metres. */
const CELL = 11
/** Where they grow: from here to there along the world, and as far from the stream, + is the right bank. All metres. */
const FIELDS: readonly { readonly from: number; readonly to: number; readonly near: number; readonly far: number }[] = [
  { from: WORLD.farMinX + 8, to: WORLD.farMaxX - 8, near: -44, far: 44 },
  // The mountain, where it goes on beyond that.
  { from: MOUNTAIN.x - 58, to: MOUNTAIN.x + 58, near: 44, far: 110 },
]
/** One corner of every square. Its place in this list gives a square its random numbers: add new fields at the end. */
const SQUARES = FIELDS.flatMap(({ from, to, near, far }) => {
  const [columns, rows] = [Math.floor((to - from) / CELL), Math.round((far - near) / CELL)]
  return Array.from({ length: columns * rows }, (_, n) => ({ x: from + Math.floor(n / rows) * CELL, distance: near + (n % rows) * CELL }))
})
/** How many of the places that suit a bush have one, and how much of that is left in the meadow, which is mown. */
const DENSE = { forest: 0.55, meadow: 0.35 } as const
/** Places looked at for a group, and for each of its plants. */
const TRIES = 6
/** A place that suits a kind less than this gets none of the group. */
const LEAST = 0.12
/** Steeper ground than this holds no bush, rise per run. */
const STEEPEST = 0.85
/** Room between the feet, metres: to trunks, boulders and loose things, to the water, to deep mud, to the shovel and to the tower. */
const ROOM = { trunk: 0.55, boulder: 0.25, item: 0.4, water: 0.35, shovel: 2.5, walls: 9 } as const
/** Ground that is trodden more than this belongs to the path, 0..1. */
const TRODDEN = 0.15
/** Upright bushes lean by no more than this, radians. */
const LEAN = 0.07
/** The views of the first photos, which show no bushes: stretches along the stream, and how far from it, metres. */
const VIEWS: readonly { readonly from: number; readonly to: number; readonly within: number }[] = [{ from: 0, to: 27, within: 8 }, { from: 52, to: 82, within: 7.5 }]

/** What was there before the bushes. */
export interface Before {
  readonly trees: readonly TreePlacement[]
  readonly boulders: readonly BoulderPlacement[]
  readonly items: readonly ItemSpawn[]
  readonly shovelSpots: readonly { readonly x: number; readonly z: number }[]
  /** Ways, water crossings, lying wood and the places of the photos. */
  readonly isTaken: Occupies
}

const footOf = (name: BushName, scale: number): number => {
  const { footprint, radius } = SPECIES[speciesIndex(name)]!
  return (footprint + radius) * scale
}

/** Tells whether the foot of a bush has room at a place. */
const roomBetween = ({ trees, boulders, items, shovelSpots, isTaken }: Before): Occupies => {
  const trunks = new TreeIndex(trees)
  const near = <T extends { readonly x: number }>(all: readonly T[]): ((x: number) => readonly T[]) => {
    const cells = Map.groupBy(all, ({ x }) => Math.floor(x / CELL))
    return (x) => [-1, 0, 1].flatMap((n) => cells.get(Math.floor(x / CELL) + n) ?? [])
  }
  const [stones, things] = [near(boulders), near(items)]
  return (x, z, size) => {
    const distance = Math.abs(streamDistance(x, z))
    if (distance < halfWidth(x) + ROOM.water + size || VIEWS.some(({ from, to, within }) => x > from && x < to && distance < within)) return false
    if (distanceToWalls(x, z) < ROOM.walls || onTrail(x, z) > TRODDEN || mireAt(x, z) > 0 || isTaken(x, z, size)) return false
    if (trunks.between(x - 3, x + 3).some((tree) => Math.hypot(tree.x - x, tree.z - z) < size + (SPECIES[tree.species]!.footprint + SPECIES[tree.species]!.radius) * tree.scale + ROOM.trunk)) return false
    return stones(x).every((stone) => Math.hypot(stone.x - x, stone.z - z) > size + stone.scale * BOULDER_SIZE + ROOM.boulder)
      && things(x).every((thing) => Math.hypot(thing.x - x, thing.z - z) > size + ROOM.item) && shovelSpots.every((spot) => Math.hypot(spot.x - x, spot.z - z) > ROOM.shovel)
  }
}

/** Which kind takes this place, if any. The more of them like it, the sooner there is one. */
const settle = (place: Niche, x: number, roll: number): BushName | null => {
  if (place.steep > STEEPEST) return null
  const dense = DENSE.forest * (1 - meadowWeight(x) * (1 - DENSE.meadow))
  let left = roll / dense
  return NAMES.find((name) => (left -= BUSHES[name].likes(place)) < 0) ?? null
}

const plantAt = (name: BushName, x: number, z: number, scale: number, random: Random): Omit<TreePlacement, 'id'> => {
  const [nx, ny, nz] = terrainNormal(x, z, 0.5)
  const { lies } = BUSHES[name]
  const [leanX, leanZ] = lies ? [Math.atan(nx / ny), Math.atan(nz / ny)] : [between(random, -LEAN, LEAN), between(random, -LEAN, LEAN)]
  // One shape for each kind: turned and of another size nobody recognises it, and two would be drawn one after the other.
  return { species: speciesIndex(name), shape: 0, x, y: lies ? terrainHeight(x, z) - 0.02 : footing(name, x, z, scale), z, yaw: random() * Math.PI * 2, scale, leanX, leanZ }
}

const GOLDEN = Math.PI * (3 - Math.sqrt(5))

/** One group of a kind around a place, as far as there is room for it. */
const growGroup = (name: BushName, x0: number, distance: number, isFree: Occupies, random: Random): readonly Omit<TreePlacement, 'id'>[] => {
  const { group, apart, scale, likes } = BUSHES[name]
  const count = Math.round(between(random, group[0] - 0.4, group[1] + 0.4))
  const turn = random() * Math.PI * 2
  return Array.from({ length: count }, (_, n) => {
    const away = apart * Math.sqrt(n) * between(random, 0.85, 1.25)
    const [x, z, size] = [x0 + Math.cos(turn + n * GOLDEN) * away, zAt(x0, distance) + Math.sin(turn + n * GOLDEN) * away, between(random, ...scale)]
    const place = nicheAt(x, streamDistance(x, z))
    return place.steep < STEEPEST && likes(place) > LEAST && isFree(x, z, footOf(name, size)) ? [plantAt(name, x, z, size, random)] : []
  }).flat()
}

/**
 * Bushes in small groups, each kind where it likes to grow. They come after everything else and have numbers of their own, so that
 * all other trees and things stay where they always were, and every square has its own: a change in one place leaves the others alone.
 */
export const plantBushes = (before: Before, seed: number): readonly TreePlacement[] => {
  const isFree = roomBetween(before)
  const planted = SQUARES.flatMap((corner, square) => {
    const random = createRandom(seed * 7919 + square * 104729)
    const roll = random()
    for (let tries = 0; tries < TRIES; tries++) {
      const [x, distance] = [corner.x + random() * CELL, corner.distance + random() * CELL]
      const name = settle(nicheAt(x, distance), x, roll)
      if (!name || !isFree(x, zAt(x, distance), footOf(name, 1))) continue
      return growGroup(name, x, distance, isFree, random)
    }
    return []
  })
  return planted.map((bush, n) => ({ id: before.trees.length + n, ...bush }))
}
