import { add, lerp, normalize, scale, sub, vec3, type Vec3 } from '../core/math'
import type { BranchNode } from '../world/treeSkeleton'
import { TILE } from './tubeBark'

/** The numbers of a mesh of wood while it grows. */
export interface Growing {
  readonly position: number[]
  readonly normal: number[]
  readonly uv: number[]
  /** Radius, how freely it moves or which face it belongs to, phase, and height above the foot: see the wood shader. */
  readonly twig: number[]
  /** Only for meshes that are not instanced. */
  readonly look: number[]
  readonly index: number[]
}
/** What all corners of an end tell the wood shader. */
export type TwigNumbers = readonly [radius: number, freedom: number, phase: number, height: number]

/** One of the two ends of a tube. */
export interface End {
  readonly node: BranchNode
  /** Away from the wood. */
  readonly out: Vec3
  /** The first corner of the ring that it closes. */
  readonly rim: number
  readonly sides: number
  readonly isFar: boolean
  readonly twig: TwigNumbers
}

/** Returns the number of the new corner. */
export const addCorner = ({ position, normal, uv, twig }: Growing, at: Vec3, out: Vec3, u: number, v: number, [radius, freedom, phase, height]: TwigNumbers): number => {
  position.push(at.x, at.y, at.z)
  normal.push(out.x, out.y, out.z)
  uv.push(u, v)
  twig.push(radius, freedom, phase, height)
  return position.length / 3 - 1
}

const cornerAt = ({ position }: Growing, n: number): Vec3 => vec3(position[n * 3]!, position[n * 3 + 1]!, position[n * 3 + 2]!)

/** Triangles from the middle to a ring of corners. */
const addFan = ({ index }: Growing, middle: number, rim: number, { sides, isFar }: Pick<End, 'sides' | 'isFar'>): void => {
  for (let s = 0; s < sides; s++) index.push(middle, rim + s + (isFar ? 0 : 1), rim + s + (isFar ? 1 : 0))
}

/** Closes the ring with its own corners: nobody looks at the ends of wood that grows. */
export const addCap = (mesh: Growing, end: End, u: number, v: number): void =>
  addFan(mesh, addCorner(mesh, end.node, end.out, u, v, end.twig), end.rim, end)

/** Radius of the sawn face in the texture `cut_wood`, with its bark, as a share of the tile. */
const SAWN_EDGE = 0.47
/** A flat end with corners of its own, because light and texture break at its edge. */
export const addFace = (mesh: Growing, end: End): void => {
  const { node, out, rim, sides, twig } = end
  const middle = addCorner(mesh, node, out, 0.5, 0.5, twig)
  for (let s = 0; s <= sides; s++) {
    const angle = (s / sides) * Math.PI * 2
    addCorner(mesh, cornerAt(mesh, rim + s), out, 0.5 + SAWN_EDGE * Math.cos(angle), 0.5 + SAWN_EDGE * Math.sin(angle), twig)
  }
  // The rings run the same way at both ends, so one of the faces has to be turned over.
  addFan(mesh, middle, middle + 1, end)
}

/**
 * Wood tears along its fibres: from the edge of a broken end splinters stand up, and the middle is hollow. Rings from the bark
 * to the middle: distance from the axis, share of the length of the splinters, and where the light comes from, outward and along.
 */
const TORN = [{ out: 1, up: 0, lit: [1, 0] }, { out: 0.84, up: 1, lit: [0.75, 0.65] }, { out: 0.5, up: 0.35, lit: [-0.55, 0.83] }, { out: 0, up: 0.12, lit: [0, 1] }] as const
/** Length of the splinters, in radii. */
const SPLINTER = [0.1, 0.9] as const
const splinterAt = (s: number, phase: number): number => lerp(...SPLINTER, (0.5 + 0.5 * Math.sin(s * 2.4 + phase * 5.3)) * (0.5 + 0.5 * Math.sin(s * 5.1 + phase * 3.7)) ** 2)

/** A splintered end. */
export const addTear = (mesh: Growing, { node, out, rim, sides, isFar, twig }: End): void => {
  const first = mesh.position.length / 3
  const middle = vec3(node.x, node.y, node.z)
  for (const ring of TORN) for (let s = 0; s <= sides; s++) {
    const away = sub(cornerAt(mesh, rim + s), middle)
    const up = node.r * (ring.out === 0 ? ring.up : splinterAt(s % sides, twig[2]) * ring.up)
    const place = add(middle, add(scale(away, ring.out), scale(out, up)))
    const lit = normalize(add(scale(normalize(away), ring.lit[0]), scale(out, ring.lit[1])))
    addCorner(mesh, place, lit, s / sides, (up + node.r * (1 - ring.out)) / TILE, twig)
  }
  for (let r = 1; r < TORN.length; r++) for (let s = 0; s < sides; s++) {
    const [a, b] = [first + (r - 1) * (sides + 1) + s, first + r * (sides + 1) + s]
    mesh.index.push(...(isFar ? [a, a + 1, b, a + 1, b + 1, b] : [a, b, a + 1, a + 1, b, b + 1]))
  }
}
