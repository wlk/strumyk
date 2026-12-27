import { dot, lerp, normalize, vec3, type Vec3 } from '../core/math'
import { between, createRandom, type Random } from '../core/random'
import { noise2 } from '../core/noise'
import type { CapsuleSegment } from '../sim/rasterize'
import { BLOCKS, LOG_SIZES, VARIANTS, type ItemKind } from './kinds'
import type { BranchNode } from './treeSkeleton'

/** Shape of a loose object in its own space, before the per-item scale. */
export interface RockShape {
  readonly kind: 'rock'
  /** Distance from the centre to the surface in a unit direction. */
  readonly surface: (direction: Vec3) => number
  /** Half extents, used as an ellipsoid by the water. */
  readonly radii: Vec3
}
export interface WoodShape {
  readonly kind: 'stick' | 'branch' | 'log' | 'shovel'
  /** Drawn limbs, main one first. */
  readonly limbs: readonly (readonly BranchNode[])[]
  /** The thicker part, used for collisions and for water. */
  readonly capsules: readonly CapsuleSegment[]
}
export type ItemShape = RockShape | WoodShape

/** Evenly spread unit directions. */
export const sphereDirections = (count: number): readonly Vec3[] =>
  Array.from({ length: count }, (_, i) => {
    const y = 1 - (2 * (i + 0.5)) / count
    const r = Math.sqrt(1 - y * y)
    const a = i * 2.399963
    return vec3(Math.cos(a) * r, y, Math.sin(a) * r)
  })

const EDGE = 6
/** A block that somebody hewed for a wall: a brick with worn edges. */
const makeBlock = (variant: number, random: Random): RockShape => {
  const radii = vec3(between(random, 0.128, 0.146), between(random, 0.078, 0.086), between(random, 0.095, 0.11))
  const surface = (d: Vec3): number => {
    const box = (Math.abs(d.x / radii.x) ** EDGE + Math.abs(d.y / radii.y) ** EDGE + Math.abs(d.z / radii.z) ** EDGE) ** (-1 / EDGE)
    return box * (1 + 0.035 * noise2(d.x * 4 + variant * 7, d.y * 4 + d.z * 5))
  }
  return { kind: 'rock', surface, radii }
}

/** Broken sandstone: an ellipsoid cut by a few random planes. */
const makeRock = (variant: number, random: Random): RockShape => {
  const radii = vec3(between(random, 0.12, 0.16), between(random, 0.075, 0.11), between(random, 0.1, 0.13))
  const cuts = Array.from({ length: 9 }, () => ({
    normal: normalize(vec3(between(random, -1, 1), between(random, -0.8, 0.8), between(random, -1, 1))),
    reach: between(random, 0.7, 0.93),
  }))
  const surface = (d: Vec3): number => {
    const round = 1 / Math.hypot(d.x / radii.x, d.y / radii.y, d.z / radii.z)
    const cut = cuts.reduce((best, { normal, reach }) => {
      const facing = dot(d, normal)
      if (facing <= 0.05) return best
      const extent = Math.hypot(normal.x * radii.x, normal.y * radii.y, normal.z * radii.z)
      return Math.min(best, (extent * reach) / facing)
    }, round)
    return cut * (1 + 0.03 * noise2(d.x * 3 + variant * 7, d.y * 3 + d.z * 4))
  }
  const points = sphereDirections(120).map((d) => ({ d, r: surface(d) }))
  const extent = (axis: 'x' | 'y' | 'z') => Math.max(...points.map(({ d, r }) => Math.abs(d[axis]) * r)) * 0.96
  return { kind: 'rock', surface, radii: vec3(extent('x'), extent('y'), extent('z')) }
}

/** A crooked piece of wood along +X, centred on the origin. */
const makeLimb = (length: number, r0: number, r1: number, segments: number, wander: number, random: Random): readonly BranchNode[] => {
  let y = 0
  let z = 0
  const raw = Array.from({ length: segments + 1 }, (_, i) => {
    const t = i / segments
    if (i > 0) {
      y += between(random, -1, 1) * wander
      z += between(random, -1, 1) * wander * 1.4
    }
    return { x: (t - 0.5) * length, y, z, r: lerp(r0, r1, t) }
  })
  const my = raw.reduce((sum, n) => sum + n.y, 0) / raw.length
  const mz = raw.reduce((sum, n) => sum + n.z, 0) / raw.length
  return raw.map((n) => ({ ...n, y: n.y - my, z: n.z - mz }))
}

const toCapsules = (nodes: readonly BranchNode[]): readonly CapsuleSegment[] =>
  nodes.slice(1).map((b, i) => ({ a: nodes[i]!, b, radius: (nodes[i]!.r + b.r) / 2 }))

const makeStick = (random: Random): WoodShape => {
  const length = between(random, 0.45, 1.05)
  const main = makeLimb(length, between(random, 0.014, 0.024), 0.009, 4, length * 0.028, random)
  const stub = main[2]!
  const twig: readonly BranchNode[] = [
    { ...stub, r: 0.007 },
    { x: stub.x + 0.09, y: stub.y + 0.03, z: stub.z + 0.07, r: 0.0035 },
  ]
  return { kind: 'stick', limbs: random() < 0.6 ? [main, twig] : [main], capsules: toCapsules(main) }
}

const makeBranch = (random: Random): WoodShape => {
  const length = between(random, 2.2, 3.4)
  const main = makeLimb(length, between(random, 0.034, 0.05), 0.013, 7, length * 0.022, random)
  const twigs = Array.from({ length: 6 }, (_, n): readonly BranchNode[] => {
    const from = main[2 + Math.floor(((n + random() * 0.6) / 6) * 5)]!
    const reach = between(random, 0.45, 1.1)
    const side = n % 2 ? 1 : -1
    const rise = between(random, -0.05, 0.3)
    return Array.from({ length: 5 }, (_, i) => {
      const t = i / 4
      return {
        x: from.x + reach * 0.72 * t, y: from.y + rise * t * reach + between(random, -0.02, 0.02) * t,
        z: from.z + side * reach * 0.62 * t ** 0.9, r: lerp(Math.min(0.014, from.r * 0.6), 0.003, t),
      }
    })
  })
  // Two thicker side twigs collide as well, so a dragged branch rolls and catches like a real one.
  const caught = twigs.slice(0, 2).map((t) => ({ a: t[0]!, b: t[3]!, radius: 0.012 }))
  return { kind: 'branch', limbs: [main, ...twigs], capsules: [...toCapsules(main), ...caught] }
}

/** A sawn or broken piece of a trunk, some with the stub of a limb. */
const makeLog = (variant: number, random: Random): WoodShape => {
  const [length, thick, thin] = LOG_SIZES[variant]!
  const main = makeLimb(length, thick, thin, 6, length * 0.008, random)
  const from = main[3]!
  const stub: readonly BranchNode[] = [{ ...from, r: thin * 0.4 }, { x: from.x + 0.05, y: from.y + from.r * 1.5, z: from.z + from.r * 0.7, r: thin * 0.3 }]
  return { kind: 'log', limbs: length > 1 ? [main, stub] : [main], capsules: toCapsules(main) }
}

/** Handle along +X with the blade at the far end, and a bar across the near one for the upper hand. */
export const SHOVEL = { grip: -0.5, neck: 0.34, tip: 0.72, halfBlade: 0.12, handle: 0.017, bar: { radius: 0.0195, half: 0.07 } } as const
const makeShovel = (): WoodShape => {
  const node = (x: number, z = 0): BranchNode => ({ x, y: 0, z, r: SHOVEL.handle })
  const blade = [-1, 0, 1].map((side): CapsuleSegment => ({
    a: vec3(SHOVEL.neck, 0, side * SHOVEL.halfBlade * 0.8), b: vec3(SHOVEL.tip - Math.abs(side) * 0.05, 0, side * SHOVEL.halfBlade * 0.7), radius: 0.016,
  }))
  const handle = [node(SHOVEL.grip), node(-0.1), node(SHOVEL.neck)]
  return { kind: 'shovel', limbs: [handle], capsules: [...toCapsules(handle), ...blade] }
}

const MAKERS: Record<ItemKind, (variant: number, random: Random) => ItemShape> = {
  rock: makeRock,
  stick: (_, random) => makeStick(random),
  branch: (_, random) => makeBranch(random),
  log: makeLog,
  shovel: makeShovel,
}

const buildAll = (kind: ItemKind, seed: number): readonly ItemShape[] =>
  Array.from({ length: VARIANTS[kind] }, (_, v) => MAKERS[kind](v, createRandom(seed + v * 101)))

export const ITEM_SHAPES: Record<ItemKind, readonly ItemShape[]> = {
  rock: [...buildAll('rock', 11), ...Array.from({ length: BLOCKS }, (_, n) => makeBlock(VARIANTS.rock + n, createRandom(71 + n)))],
  stick: buildAll('stick', 23),
  branch: buildAll('branch', 37),
  log: buildAll('log', 53),
  shovel: buildAll('shovel', 1),
}
