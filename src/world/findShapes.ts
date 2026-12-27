import { clamp01, vec3 } from '../core/math'
import { noise2 } from '../core/noise'
import { between, type Random } from '../core/random'
import { measured, roundness, type RockShape, type WoodShape } from './shapes'
import type { BranchNode } from './treeSkeleton'

/** A slab of bark that came off a trunk. Metres; it curves like the trunk did. */
const BARK = { length: [0.28, 0.62], width: [0.13, 0.25], trunk: [0.13, 0.3], half: [0.008, 0.012], ragged: 0.07 } as const
/** Strips that are drawn, and points along each of them. */
const STRIPS = 7
const POINTS = 7
/** Every n-th strip is solid: closer ones would lie inside each other. */
const SOLID = 2

/** Flat below, from one edge to the other, and round above: a hand under a slab touches the edges, not the hollow between them. */
const hullOf = (limbs: WoodShape['limbs'], half: number): RockShape => {
  const nodes = limbs.flat()
  const most = (of: (node: BranchNode) => number): number => Math.max(...nodes.map(of))
  const [long, wide] = [most(({ x }) => Math.abs(x)), most(({ z }) => Math.abs(z)) + half]
  const [above, below] = [most(({ y }) => y) + half, most(({ y }) => -y) + half]
  // How fast the round side falls toward the edges: a parabola, metres per square metre.
  const falls = (above + below - 2 * half) / wide ** 2
  return measured((d) => {
    const upper = (2 * above) / Math.max(1e-6, d.y + Math.sqrt(d.y ** 2 + 4 * falls * above * d.z ** 2))
    return Math.min(upper, d.y < 0 ? below / -d.y : Infinity, long / Math.max(1e-6, Math.abs(d.x)), wide / Math.max(1e-6, Math.abs(d.z)))
  })
}

export const makeBark = (variant: number, random: Random): WoodShape => {
  const [length, width, trunk, half] = [between(random, ...BARK.length), between(random, ...BARK.width), between(random, ...BARK.trunk), between(random, ...BARK.half)]
  const middle = trunk * Math.cos(width / trunk / 4)
  const limbs = Array.from({ length: STRIPS }, (_, s): readonly BranchNode[] => {
    const angle = (s / (STRIPS - 1) - 0.5) * (width / trunk)
    // It broke off anyhow: both ends are ragged.
    const [from, to] = [-1, 1].map((end) => end * (length / 2 + BARK.ragged * noise2(s * 0.9 + variant * 5, end * 7)))
    return Array.from({ length: POINTS }, (__, n): BranchNode => {
      const x = from! + ((to! - from!) * n) / (POINTS - 1)
      const warped = 0.006 * noise2(x * 6 + variant * 3, s * 0.7)
      return { x, y: trunk * Math.cos(angle) - middle + warped, z: trunk * Math.sin(angle), r: half }
    })
  })
  const capsules = limbs.filter((_, s) => s % SOLID === 0).map((strip) => ({ a: strip[0]!, b: strip.at(-1)!, radius: half }))
  return { kind: 'bark', limbs, capsules, hull: hullOf(limbs, half) }
}

/** Where the bracket grew out of the trunk it is flat, and below, where the pores are, nearly so. Shares of its half axes. */
const BRACKET = { back: 0.42, below: 0.5 } as const
/** Every year adds a ridge. */
const RIDGES = { deep: 0.035, across: 15 } as const

/** Tinder fungus: a hoof that sticks out toward +X. */
export const makeFungus = (variant: number, random: Random): RockShape => {
  const radii = vec3(between(random, 0.075, 0.1), between(random, 0.05, 0.075), between(random, 0.08, 0.115))
  return measured((d) => {
    const flat = Math.min(d.x < -0.02 ? (radii.x * BRACKET.back) / -d.x : Infinity, d.y < -0.02 ? (radii.y * BRACKET.below) / -d.y : Infinity)
    const upper = clamp01(d.y * 4 + 0.6)
    const grown = 1 + upper * RIDGES.deep * Math.sin(Math.asin(d.y) * RIDGES.across + variant) + 0.05 * noise2(d.z * 3 + variant * 7, d.x * 3)
    return Math.min(flat, roundness(d, radii) * grown)
  })
}

/** A cushion of moss, flat where it sat on the wood. */
export const makeMoss = (variant: number, random: Random): RockShape => {
  const radii = vec3(between(random, 0.09, 0.14), between(random, 0.055, 0.075), between(random, 0.08, 0.12))
  return measured((d) => {
    const lumpy = 1 + 0.14 * noise2(d.x * 2.6 + variant * 7, d.z * 2.6) + 0.05 * noise2(d.x * 7, d.z * 7 + variant)
    return Math.min(d.y < -0.02 ? (radii.y * 0.4) / -d.y : Infinity, roundness(d, radii) * lumpy)
  })
}
