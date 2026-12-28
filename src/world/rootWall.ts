import { add, clamp01, cross, lerp, normalize, scale, sub, vec3, type Vec3 } from '../core/math'
import { fbm2 } from '../core/noise'
import { terrainHeight } from './terrain'
import type { BranchNode } from './treeSkeleton'
import type { Uprooted } from './uprooted'

/**
 * The earth that a falling tree tore out of the ground, held together by its roots: it stands upright at the foot of the trunk,
 * jagged above, and broad below, where it still sticks in the ground.
 */
export interface RootWall {
  /** The middle of the wall, where the trunk ends. */
  readonly middle: Vec3
  /** Unit lengths: away from the trunk, to one side along the wall, and up in it. */
  readonly axis: Vec3
  readonly side: Vec3
  readonly up: Vec3
  readonly radius: number
  readonly thickness: number
  /** Radius of the trunk where it ends in the wall. */
  readonly trunk: number
  /** Metres from the middle down to where it ends, below the ground and below the hollow beside it. */
  readonly down: number
  /** Makes one wall different from the others. */
  readonly seed: number
}

/** The wall goes on below the ground, metres and as a share of its radius: so far that nobody sees how it gets thin at its lower edge. */
const BURIED = { least: 0.45, share: 0.4 } as const
/** Where the ground below it is asked for: across the wall, as shares of the radius, and behind and before it, as shares of its thickness. */
const BELOW = { across: [-0.8, -0.4, 0, 0.4, 0.8], behind: [-1.2, 0, 1.2] } as const
/**
 * Its outline: how square it is above and below its middle (2 is an ellipse), how much broader it gets toward the ground, and how
 * jagged its upper edge is, all in shares of the radius. Below it is nearly a box: an egg would seem to stand on the ground.
 */
const OUTLINE = { above: 2.5, below: 7, broader: 0.16, jagged: 0.42, peaks: 2.1 } as const
/** Lumps on its faces, as a share of the thickness, their size in metres, and how much of them is left at the edge. */
const LUMPS = { share: 0.62, size: 0.42, atEdge: 0.4 } as const
/** Nowhere is it thinner than this from its middle to one face, as a share of the thickness. */
const THINNEST = 0.12
/** Crumbled earth lies against its foot: so much thicker is it there, and less with every so many metres above the ground. */
const FOOT = { thicker: 1.3, fades: 0.28 } as const
/** How its faces bend back to the edge: the higher `flat`, the closer to the edge they begin to. */
const ROUND = { flat: 4, bend: 0.75 } as const

export const rootWallOf = (foot: BranchNode, next: Vec3, { radius, thickness }: Pick<Uprooted, 'radius' | 'thickness'>): RootWall => {
  const axis = normalize(sub(foot, next))
  const side = normalize(cross(axis, vec3(0, 1, 0)))
  // The floor of the hollow counts, on a slope the lower side, and that the wall leans.
  const above = Math.max(...BELOW.across.flatMap((across) => BELOW.behind.map((behind) => {
    const { x, y, z } = add(foot, add(scale(side, across * radius), scale(axis, behind * thickness)))
    return y - terrainHeight(x, z)
  })))
  return {
    middle: vec3(foot.x, foot.y, foot.z), axis, side, up: cross(side, axis), radius, thickness, trunk: foot.r,
    down: above + Math.max(BURIED.least, BURIED.share * radius), seed: Math.abs(foot.x * 1.7 + foot.z * 0.9) % 97,
  }
}

/** The way from the middle of the wall to its edge, metres. The angle goes from one side over the top. */
export const edgeAt = ({ radius, down, seed }: RootWall, angle: number): number => {
  const [c, s] = [Math.abs(Math.cos(angle)), Math.sin(angle)]
  const [wide, high, square] = s < 0 ? [radius * (1 - OUTLINE.broader * s), down, OUTLINE.below] : [radius, radius, OUTLINE.above]
  const smooth = ((c / wide) ** square + (Math.abs(s) / high) ** square) ** (-1 / square)
  const jag = fbm2(Math.cos(angle) * OUTLINE.peaks + seed, s * OUTLINE.peaks + seed * 0.37, 4)
  // Below the ground nobody sees the edge, and it must not come up there.
  return smooth + (s < 0 ? Math.max(jag, 0) * (1 + s) : jag) * OUTLINE.jagged * radius
}

/**
 * A place on the surface of the wall. `out`: 0 in the middle and 1 at the edge. `face`: from -1 on the side of the trunk to 1 on
 * the side of the hollow; between them it goes around the edge or, further in, through the earth.
 */
export const wallPoint = (wall: RootWall, angle: number, out: number, face: number): Vec3 => {
  const { middle, axis, side, up, thickness, seed } = wall
  const way = edgeAt(wall, angle) * out
  const [aside, above] = [Math.cos(angle) * way, Math.sin(angle) * way]
  const flat = add(middle, add(scale(side, aside), scale(up, above)))
  const over = Math.max(0, flat.y - terrainHeight(flat.x, flat.z))
  const lumps = fbm2(aside / LUMPS.size + seed + (face < 0 ? 31 : 0), above / LUMPS.size - seed, 4)
  const thick = (thickness / 2) * (1 + FOOT.thicker * Math.exp(-over / FOOT.fades)) + thickness * LUMPS.share * lumps * lerp(1, LUMPS.atEdge, out * out)
  return add(flat, scale(axis, face * Math.max(thickness * THINNEST, thick)))
}

/** The surface as rings around the middle, from the side of the trunk to the side of the hollow: how far out, and which face. */
export const wallRings = (count: number): readonly { readonly out: number; readonly face: number }[] => Array.from({ length: count }, (_, n) => {
  const t = (n / (count - 1)) * 2 - 1
  // Evenly over both faces, and with enough rings around the edge.
  const out = Math.sin((1 - Math.abs(t)) * (Math.PI / 2)) ** 0.8
  return { out: clamp01(out), face: Math.sign(t) * (1 - clamp01(out) ** ROUND.flat) ** ROUND.bend }
})

/** Where a root begins that comes out of the trunk, `out` metres from its middle and `along` metres toward the crown. */
export const trunkPoint = ({ middle, axis, side, up }: RootWall, angle: number, out: number, along: number): Vec3 =>
  add(middle, add(scale(axis, -along), add(scale(side, Math.cos(angle) * out), scale(up, Math.sin(angle) * out))))
