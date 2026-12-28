import { add, clamp, cross, dot, length, lerp, normalize, scale, sub, vec3, type Vec3 } from '../core/math'
import { between, createRandom, type Random } from '../core/random'
import type { FallenWood } from './layout'
import type { WoodShape } from './shapes'
import { growPlateRoots } from './plateRoots'
import { terrainHeight } from './terrain'
import { growBough, growStumpRoots, sample, turnedBy, type Habit } from './treeGrowth'
import type { BranchNode } from './treeSkeleton'

/**
 * What still grows on wood that fell, or grew there: limbs, stubs and twigs. Only the picture has them. They are made from the wood
 * itself with random numbers of their own, so neither the forest nor any saved walk changes with them.
 */

/** Dead limbs hang, and their twigs dried up in all directions. */
const DEAD: Habit = { flat: 0.6, forks: [5, 4], gnarl: 0.75, lift: -0.03 }
/** Limbs sit in the part of a trunk that was its crown. After years on the ground they have rotted off: how much moss tells that. They hold no body back, so none is thicker than an arm. */
const LIMBS = { sides: [1, 1.5], from: 0.42, to: 0.94, perMetre: 0.5, most: 4, mossy: 0.75, long: [6, 13], longest: 3.2, thick: 0.42, thickest: 0.055, twigs: 0.6 } as const
/** Stubs of broken limbs: number per metre, how far they stand out, metres, and thickness as a share of the trunk, but not more than so many metres. */
const STUBS = { perMetre: 0.75, long: [0.06, 0.32], thick: [0.16, 0.34], most: 0.065 } as const
/** Angle from the top of a lying trunk, radians. The top is free, because people walk there, and what was below broke off. */
const SIDES = [0.75, 1.9] as const
/** The limb leans toward the crown by this angle to the trunk, radians. */
const LEAN = [0.75, 1.15] as const
/** Twigs on the thin boughs of a heap, by share of their length. */
const HEAP = { each: 5, from: 0.2, long: [0.26, 0.5], thick: 0.6 } as const
/** Limbs keep so far from fungi, metres. */
const CLEAR = 0.07
/** Smaller twigs on the twigs of a branch that one can carry, metres. */
const CARRIED = { each: 3, long: [0.07, 0.2], thick: 0.55, tip: 0.0012 } as const

/** A limb with all its twigs: it goes or stays as a whole. */
type Limb = readonly FallenWood[]

const randomOf = ({ nodes }: FallenWood): Random => createRandom(Math.round(nodes[0]!.x * 100) * 31 + Math.round(nodes[0]!.z * 100) + 77)
const longOf = ({ nodes }: FallenWood): number => nodes.slice(1).reduce((sum, node, n) => sum + length(sub(node, nodes[n]!)), 0)

/** What would reach into the ground lies on it. */
const laid = (nodes: readonly BranchNode[]): readonly BranchNode[] =>
  nodes.map((node, n) => (n === 0 ? node : { ...node, y: Math.max(node.y, terrainHeight(node.x, node.z) + node.r * 0.6) }))

/** Out of the trunk, `angle` away from its top, and leaning toward the thin end. */
const outOf = (dir: Vec3, angle: number, lean: number): Vec3 => {
  const side = normalize(cross(dir, Math.abs(dir.y) > 0.9 ? vec3(1, 0, 0) : vec3(0, 1, 0)))
  const out = add(scale(side, Math.sin(angle)), scale(cross(side, dir), Math.cos(angle)))
  return add(scale(dir, Math.cos(lean)), scale(out, Math.sin(lean)))
}

const drawn = (wood: FallenWood, nodes: readonly BranchNode[]): FallenWood =>
  ({ nodes: laid(nodes), moss: wood.moss * 0.6, solid: false, ...(wood.skin ? { skin: wood.skin } : {}) })

const boughFrom = (wood: FallenWood, start: Vec3, dir: Vec3, long: number, r: number, level: 2 | 3, random: Random): readonly FallenWood[] => {
  const { branches, twigs } = growBough({ start, dir, length: long, r, level, phase: 0 }, DEAD, random)
  // The finest twigs broke when it fell.
  const left = twigs.filter(() => random() < LIMBS.twigs)
  return [...branches.map(({ nodes }) => nodes), ...left.map(({ from, to, r: thick }) => [{ ...from, r: thick }, { ...to, r: thick * 0.5 }])].map((nodes) => drawn(wood, nodes))
}

const stubsOn = (wood: FallenWood, isStanding: boolean, random: Random): readonly FallenWood[] =>
  Array.from({ length: Math.max(1, Math.round(longOf(wood) * STUBS.perMetre)) }, (_, n) => {
    const { node, dir } = sample(wood.nodes, between(random, isStanding ? 0.35 : 0.08, 0.95))
    const angle = isStanding ? n * 2.4 : (n % 2 ? 1 : -1) * between(random, ...SIDES)
    const way = outOf(dir, angle, between(random, ...LEAN))
    const [long, r] = [node.r + between(random, ...STUBS.long), Math.min(STUBS.most, node.r * between(random, ...STUBS.thick))]
    const stub = drawn(wood, [0, 0.6, 1].map((t): BranchNode => ({ ...add(node, scale(way, long * t)), r: r * lerp(1.35, 0.8, t) })))
    // The same bark as the trunk, and torn off at the end.
    return { ...stub, moss: wood.moss, torn: [false, true] as const }
  })

const limbsOn = (wood: FallenWood, random: Random): readonly Limb[] => {
  if (wood.moss >= LIMBS.mossy) return []
  const count = clamp(Math.round(longOf(wood) * LIMBS.perMetre), 1, LIMBS.most)
  return Array.from({ length: count }, (_, n) => {
    const { node, dir } = sample(wood.nodes, lerp(LIMBS.from, LIMBS.to, (n + random()) / count))
    const way = outOf(dir, (n % 2 ? 1 : -1) * between(random, ...LIMBS.sides), between(random, ...LEAN))
    return boughFrom(wood, vec3(node.x, node.y, node.z), way, Math.min(LIMBS.longest, node.r * between(random, ...LIMBS.long)), Math.min(LIMBS.thickest, node.r * LIMBS.thick), 2, random)
  })
}

const twigsOn = (wood: FallenWood, random: Random): readonly Limb[] => Array.from({ length: HEAP.each }, (_, n) => {
  const { node, dir } = sample(wood.nodes, lerp(HEAP.from, 0.95, (n + random()) / HEAP.each))
  const way = turnedBy(dir, between(random, 0.5, 0.95), n * Math.PI + between(random, -0.7, 0.7))
  return boughFrom(wood, vec3(node.x, node.y, node.z), way, longOf(wood) * between(random, ...HEAP.long), node.r * HEAP.thick, 3, random)
})

const limbsOf = (wood: FallenWood): readonly Limb[] => {
  const random = randomOf(wood)
  switch (wood.form) {
    case 'trunk': return [...stubsOn(wood, false, random).map((stub) => [stub]), ...limbsOn(wood, random)]
    case 'snag': return stubsOn(wood, true, random).map((stub) => [stub])
    case 'bough': return twigsOn(wood, random)
    // The first node lies in the ground, the second is where the roots begin.
    case 'stump': return growStumpRoots(wood.nodes[1]!, terrainHeight, random).map((nodes) => [{ nodes, moss: wood.moss, solid: false, ...(wood.skin ? { skin: wood.skin } : {}) }])
    default: return []
  }
}

const distanceToWay = (p: Vec3, a: Vec3, b: Vec3): number => {
  const way = sub(b, a)
  return length(sub(p, add(a, scale(way, clamp(dot(sub(p, a), way) / Math.max(1e-9, dot(way, way)), 0, 1)))))
}
const isCovering = ({ nodes }: FallenWood, p: Vec3): boolean => nodes.some((b, n) => n > 0 && distanceToWay(p, nodes[n - 1]!, b) < nodes[n - 1]!.r + CLEAR)

/** Everything that is drawn on a piece of wood besides itself. `taken`: fungi, which would vanish inside a limb. */
export const grownOn = (wood: FallenWood, taken: readonly Vec3[] = []): readonly FallenWood[] => {
  if (wood.wall) return growPlateRoots(wood.wall, randomOf(wood))
  const reach = longOf(wood) + LIMBS.longest
  const near = wood.form ? taken.filter((p) => length(sub(p, wood.nodes[0]!)) < reach) : []
  return limbsOf(wood).filter((limb) => !limb.some((part) => near.some((p) => isCovering(part, p)))).flat()
}

/** Small twigs on the side twigs of a branch that one can carry. Hands do not feel them. */
export const twigletsOn = ({ limbs }: WoodShape, variant: number): readonly (readonly BranchNode[])[] => {
  const random = createRandom(variant * 131 + 9)
  return limbs.slice(1).flatMap((limb) => Array.from({ length: CARRIED.each }, (_, n) => {
    const { node, dir } = sample(limb, lerp(0.35, 1, (n + random()) / CARRIED.each))
    const [way, long] = [turnedBy(dir, between(random, 0.45, 0.9), n * Math.PI + between(random, -0.6, 0.6)), between(random, ...CARRIED.long)]
    const r = Math.max(CARRIED.tip, node.r * CARRIED.thick)
    return [{ ...node, r }, { ...add(node, add(scale(way, long * 0.5), vec3(0, 0.012, 0))), r: lerp(r, CARRIED.tip, 0.5) }, { ...add(node, scale(way, long)), r: CARRIED.tip }]
  }))
}
