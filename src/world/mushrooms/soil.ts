import type { MushroomKind } from '../../config/mushrooms'
import { lerp, normalize, vec3 } from '../../core/math'
import { between, pick, type Random } from '../../core/random'
import type { Layout, TreePlacement } from '../layout'
import { litterDepth } from '../litter'
import { mireAt } from '../mires'
import { isIndoors, onTrail } from '../site'
import { wornAt } from '../spots/path'
import { roomFor } from '../spots/room'
import { valleyWidth, fenWeight, halfWidth, meadowWeight, ravineWeight, streamDistance } from '../stream'
import { terrainHeight, terrainNormal } from '../terrain'
import { SPECIES } from '../treeSkeleton'
import { TreeIndex } from '../woods'
import { foundFamily, member, ring, roughly, scattered, tuft, type Mushroom, type Offset } from './family'

interface SoilPlan {
  readonly kind: MushroomKind
  /** Families on a stretch of 16 metres, if every place there suited them. */
  readonly dense: number
  readonly members: readonly [number, number]
  /** Its threads live together with the roots of these trees. Without a list any tree will do. */
  readonly trees?: readonly string[]
  /** How well a place along the stream suits it, 0..1. */
  readonly likes?: (x: number) => number
  readonly spread: (count: number, random: Random) => readonly Offset[]
  /** Leans outward this much at the edge of the family, like the stems of a tuft. */
  readonly splay?: number
  /** Stands at the very foot of a trunk instead of anywhere among its roots. */
  readonly atFoot?: boolean
}

const PLANS: readonly SoilPlan[] = [
  { kind: 'morel', dense: 0.45, members: [1, 4], likes: (x) => Math.max(ravineWeight(x) * 0.8, fenWeight(x), 0.45), spread: (n, r) => scattered(n, 0.45, 0.1, r) },
  { kind: 'chanterelle', dense: 0.36, members: [4, 9], trees: ['oak', 'beech', 'hornbeam'], spread: (n, r) => scattered(n, 0.32, 0.05, r) },
  { kind: 'pennyBun', dense: 0.42, members: [1, 3], trees: ['oak', 'beech', 'hornbeam', 'lime'], spread: (n, r) => scattered(n, 0.4, 0.13, r) },
  { kind: 'flyAgaric', dense: 0.34, members: [1, 4], trees: ['oak', 'beech', 'pole'], spread: (n, r) => scattered(n, 0.5, 0.15, r) },
  { kind: 'cloudedFunnel', dense: 0.42, members: [5, 9], spread: (n, r) => ring(n, 0.17, r) },
  { kind: 'honeyFungus', dense: 0.2, members: [9, 17], trees: ['oak', 'beech', 'alder', 'lime', 'hornbeam'], spread: (n, r) => tuft(n, 0.055, r), splay: 0.75, atFoot: true },
]

/** A family belongs to a tree that is not further away than this, metres. */
const ROOTS = 2.6
/** Trees further from the stream than this are left out: few people pass there, metres. */
const REACH = 9
/** A trunk with the roots at its foot is this much thicker than its species says. */
const FOOT = { clear: 2.1, beside: 2.5 } as const
/** Steeper ground slides, and deep leaves bury what grows below them, metres. */
const LIMITS = { upright: 0.84, litter: 0.075, water: 0.45, trail: 0.4, meadow: 0.6, items: 0.3, wood: 0.12 } as const
/** The foot of a stem is a little below the ground, and leaves lie around it. */
const SUNK = 0.008
const LEAVES_LIFT = 0.45
const TRIES = 14

const thickness = ({ species, scale }: TreePlacement): number => SPECIES[species]!.radius * scale

/** The open ground of the places of the photos, their trees and ways, and the side brook. Their wood counts like all other wood. */
const belongsToPlace = roomFor([])

export type Free = (x: number, z: number) => boolean

/** Tells where nothing lies, stands, flows or wallows. */
export const freeGround = ({ trees, boulders, items, wood }: Layout, index = new TreeIndex(trees)): Free => {
  const lying = wood.filter(({ solid }) => solid).flatMap(({ nodes }) => nodes.map((node, n) => ({ node, next: nodes[n + 1] ?? node })))
  const near = <T>(all: readonly T[], place: (one: T) => number): ((x: number) => readonly T[]) => {
    const cells = Map.groupBy(all, (one) => Math.floor(place(one) / 4))
    return (x) => [-1, 0, 1].flatMap((n) => cells.get(Math.floor(x / 4) + n) ?? [])
  }
  const [stones, things, logs] = [near(boulders, ({ x }) => x), near(items, ({ x }) => x), near(lying, ({ node }) => node.x)]
  return (x, z) => {
    const distance = streamDistance(x, z)
    if (Math.abs(distance) < halfWidth(x) + LIMITS.water || Math.abs(distance) > valleyWidth(x, Math.sign(distance))) return false
    if (belongsToPlace(x, z, 0) || isIndoors(x, z) || Math.max(onTrail(x, z), wornAt(x, z)) > LIMITS.trail || meadowWeight(x) > LIMITS.meadow) return false
    if (mireAt(x, z) > 0 || terrainNormal(x, z)[1] < LIMITS.upright || litterDepth(x, z) > LIMITS.litter) return false
    if (index.between(x - 2, x + 2).some((tree) => Math.hypot(tree.x - x, tree.z - z) < SPECIES[tree.species]!.footprint * tree.scale + thickness(tree) * FOOT.clear)) return false
    if (stones(x).some((stone) => Math.hypot(stone.x - x, stone.z - z) < stone.scale * 0.11 + 0.08)) return false
    if (things(x).some((thing) => Math.hypot(thing.x - x, thing.z - z) < LIMITS.items)) return false
    return logs(x).every(({ node, next }) => [0, 0.5].every((t) => Math.hypot(lerp(node.x, next.x, t) - x, lerp(node.z, next.z, t) - z) > node.r + LIMITS.wood))
  }
}

type Spot = readonly [x: number, z: number]

/** Somewhere among the roots of a tree that suits this kind. */
const findPlace = ({ trees, atFoot }: SoilPlan, from: number, size: number, index: TreeIndex, free: Free, random: Random): Spot | null => {
  const suits = (tree: TreePlacement): boolean => {
    const { name, height } = SPECIES[tree.species]!
    return (trees ? trees.includes(name) : height > 9) && Math.abs(streamDistance(tree.x, tree.z)) < REACH
  }
  const hosts = index.between(from, from + size).filter((tree) => tree.x >= from && tree.x < from + size && suits(tree))
  if (hosts.length === 0) return null
  for (let tries = 0; tries < TRIES; tries++) {
    const tree = pick(random, hosts)
    const angle = random() * Math.PI * 2
    const away = atFoot ? thickness(tree) * FOOT.beside + 0.05 : lerp(thickness(tree) * FOOT.beside + 0.2, ROOTS, random())
    const [x, z] = [tree.x + Math.cos(angle) * away, tree.z + Math.sin(angle) * away]
    if (free(x, z)) return [x, z]
  }
  return null
}

const growFamily = (plan: SoilPlan, [x0, z0]: Spot, free: Free, random: Random): readonly Mushroom[] => {
  const { kind, members, spread, splay = 0 } = plan
  const family = foundFamily(kind, random)
  const offsets = spread(Math.round(between(random, ...members)), random)
  const reach = Math.max(0.01, ...offsets.map(([a, b]) => Math.hypot(a, b)))
  return offsets.flatMap(([a, b]) => {
    const [x, z] = [x0 + a, z0 + b]
    if (!free(x, z)) return []
    const lean = 0.12
    const out = normalize(vec3((a / reach) * splay + between(random, -lean, lean), 1, (b / reach) * splay + between(random, -lean, lean)))
    const at = vec3(x, terrainHeight(x, z) - SUNK + litterDepth(x, z) * LEAVES_LIFT, z)
    // In a tuft the oldest ones stand in the middle.
    const size = splay > 0 ? lerp(1.1, 0.7, Math.hypot(a, b) / reach) * between(random, 0.8, 1.1) : between(random, 0.6, 1.15)
    return [member(family, at, out, size, true, random)]
  })
}

/** What comes out of the ground on one stretch of the stream. */
export const growFromSoil = (from: number, size: number, index: TreeIndex, free: Free, random: Random): readonly Mushroom[] =>
  PLANS.flatMap((plan) => Array.from({ length: roughly(plan.dense * (plan.likes?.(from + size / 2) ?? 1), random) }, () => {
    const place = findPlace(plan, from, size, index, free, random)
    return place ? growFamily(plan, place, free, random) : []
  }).flat())

