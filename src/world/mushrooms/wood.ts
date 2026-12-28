import type { MushroomKind } from '../../config/mushrooms'
import { add, clamp, clamp01, cross, length, lerp, lerp3, normalize, scale, sub, vec3, type Vec3 } from '../../core/math'
import { between, type Random } from '../../core/random'
import type { FallenWood } from '../layout'
import { distanceToWalls } from '../site'
import { bedHeight, corridorWidth, halfWidth, streamDistance } from '../stream'
import { STRUCTURES } from '../structures'
import { terrainHeight } from '../terrain'
import type { BranchNode } from '../treeSkeleton'
import { foundFamily, member, roughly, scattered, tuft, type Mushroom, type Offset } from './family'

interface WoodPlan {
  readonly kind: MushroomKind
  /** Families on every piece of wood, and more on every metre of it. */
  readonly each: number
  readonly perMetre: number
  readonly members: readonly [number, number]
  /** Where on a lying trunk, as angles from its top, radians. The top itself is left free: people walk there. */
  readonly side: readonly [number, number]
  /** Only on wood that is at least this thick, metres. */
  readonly thick: number
  /** Metres along the trunk and around it. */
  readonly spread: (count: number, random: Random) => readonly Offset[]
  readonly splay?: number
  /** Room it needs above the ground, metres. */
  readonly above: number
}

const PLANS: readonly WoodPlan[] = [
  { kind: 'tinderFungus', each: 0.3, perMetre: 0.09, members: [2, 6], side: [0.75, 1.75], thick: 0.12, spread: (n, r) => scattered(n, 0.34, 0.13, r).map(([a, b]) => [a, b * 0.55]), above: 0.07 },
  { kind: 'honeyFungus', each: 0.22, perMetre: 0.035, members: [10, 18], side: [0.65, 1.3], thick: 0.09, spread: (n, r) => tuft(n, 0.045, r), splay: 0.7, above: 0.02 },
  { kind: 'velvetShank', each: 0.2, perMetre: 0.05, members: [6, 12], side: [0.6, 1.4], thick: 0.08, spread: (n, r) => tuft(n, 0.032, r), splay: 0.8, above: 0.02 },
  { kind: 'oysterMushroom', each: 0.2, perMetre: 0.05, members: [4, 8], side: [0.8, 1.45], thick: 0.12, spread: (n, r) => scattered(n, 0.19, 0.055, r).map(([a, b]) => [a, b * 0.6]), above: 0.06 },
  { kind: 'elfCup', each: 0.2, perMetre: 0.06, members: [3, 8], side: [0.55, 1.1], thick: 0.08, spread: (n, r) => scattered(n, 0.13, 0.035, r), above: 0.01 },
]

/** Too thin wood dries out. What is thicker than a giant is the earth between torn roots, not wood. Metres. */
const HOST = { least: 0.08, most: 0.95 } as const
/** The drawn trunk has flat sides: stems begin a little below its round surface. */
const SURFACE = 0.97
/** Above the bed, where wood lies across the stream: high enough for the water behind a small dam, metres. */
const OVER_WATER = 0.5
/** Hoofs and shelves do not grow larger than the trunk that carries them allows: full size from this radius on, metres. */
const FULL_SIZE_AT = 0.2
const STANDING = 0.7
/** Members of a family may sit this much further round than its middle, radians: none hang below the trunk. */
const ROUND_BELOW = 0.2
/** Between any two families, or one grows through the other, metres. */
const APART = 0.2
const TRIES = 10

interface Spot { readonly middle: Vec3; readonly r: number; readonly along: Vec3 }

const lengthOf = (nodes: readonly BranchNode[]): number => nodes.slice(1).reduce((sum, node, n) => sum + length(sub(node, nodes[n]!)), 0)

/** A place in the middle of the wood, `way` metres from its first end. */
const spotAt = (nodes: readonly BranchNode[], way: number): Spot => {
  let left = way
  for (let n = 1; n < nodes.length; n++) {
    const [a, b] = [nodes[n - 1]!, nodes[n]!]
    const step = length(sub(b, a))
    if (left <= step || n === nodes.length - 1) {
      const t = clamp01(left / step)
      return { middle: lerp3(a, b, t), r: lerp(a.r, b.r, t), along: normalize(sub(b, a)) }
    }
    left -= step
  }
  throw new Error('Wood needs two ends')
}

const isStanding = ({ along }: Spot): boolean => Math.abs(along.y) > STANDING

/** Which way the surface looks at this angle: from the top of a lying trunk, from anywhere around a standing one. */
const outward = (along: Vec3, angle: number): Vec3 => {
  const side = normalize(cross(along, Math.abs(along.y) > STANDING ? vec3(1, 0, 0) : vec3(0, 1, 0)))
  const up = cross(side, along)
  return add(scale(up, Math.cos(angle)), scale(side, Math.sin(angle)))
}

const isHost = ({ solid, nodes, wall }: FallenWood): boolean => {
  const [first, last] = [nodes[0]!, nodes.at(-1)!]
  const built = STRUCTURES.some(({ from, to }) => first.x > from && first.x < to)
  return solid && !wall && !built && first.r >= HOST.least && last.r <= HOST.most && Math.max(...nodes.map(({ r }) => r)) <= HOST.most && distanceToWalls(first.x, first.z) > 0.5
}

const isDry = ({ x, y, z }: Vec3, above: number): boolean => {
  const distance = streamDistance(x, z)
  if (Math.abs(distance) > corridorWidth(x, Math.sign(distance)) || distanceToWalls(x, z) < 0.3) return false
  return y > terrainHeight(x, z) + above && (Math.abs(distance) > halfWidth(x) + 0.3 || y > bedHeight(x) + OVER_WATER)
}

/** Where a family wants to grow: metres along the wood, and the angle around it. */
interface Place { readonly way: number; readonly angle: number }

const growMembers = (plan: WoodPlan, nodes: readonly BranchNode[], total: number, { way, angle }: Place, random: Random): readonly Mushroom[] => {
  const { kind, members, side, spread, splay = 0, above } = plan
  const family = foundFamily(kind, random)
  const offsets = spread(Math.round(between(random, ...members)), random)
  const reach = Math.max(0.01, ...offsets.map(([a, b]) => Math.hypot(a, b)))
  return offsets.flatMap(([a, b]) => {
    const here = spotAt(nodes, clamp(way + a, total * 0.04, total * 0.96))
    const turned = angle + b / here.r
    if (!isStanding(here) && (Math.abs(turned) < side[0] * 0.8 || Math.abs(turned) > side[1] + ROUND_BELOW)) return []
    const surface = outward(here.along, turned)
    const at = add(here.middle, scale(surface, here.r * SURFACE))
    if (!isDry(at, above)) return []
    const out = normalize(add(surface, add(scale(here.along, (a / reach) * splay), scale(cross(here.along, surface), (b / reach) * splay))))
    const size = between(random, 0.6, 1.15) * (splay > 0 ? 1 : lerp(0.6, 1, clamp01(here.r / FULL_SIZE_AT)))
    return [member(family, at, out, size, false, random)]
  })
}

/** Looks for a place that is thick, dry and not taken by one of the `others`. */
const growFamily = (plan: WoodPlan, nodes: readonly BranchNode[], total: number, others: readonly Mushroom[], random: Random): readonly Mushroom[] => {
  for (let tries = 0; tries < TRIES; tries++) {
    const way = total * between(random, 0.08, 0.92)
    const spot = spotAt(nodes, way)
    const angle = isStanding(spot) ? random() * Math.PI * 2 : between(random, ...plan.side) * (random() < 0.5 ? -1 : 1)
    if (spot.r < plan.thick || !isDry(add(spot.middle, scale(outward(spot.along, angle), spot.r)), plan.above)) continue
    const grown = growMembers(plan, nodes, total, { way, angle }, random)
    if (grown.every(({ at }) => others.every((other) => length(sub(other.at, at)) > APART))) return grown
  }
  return []
}

/** What grows on one piece of dead wood. */
export const growOnWood = (wood: FallenWood, random: Random): readonly Mushroom[] => {
  if (!isHost(wood)) return []
  const total = lengthOf(wood.nodes)
  const families = PLANS.flatMap((plan) => Array.from({ length: roughly(plan.each + plan.perMetre * total, random) }, () => plan))
  return families.reduce<readonly Mushroom[]>((others, plan) => [...others, ...growFamily(plan, wood.nodes, total, others, random)], [])
}
