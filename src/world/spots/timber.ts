import { add, lerp, normalize, scale, sub, vec3, type Vec3 } from '../../core/math'
import { between, type Random } from '../../core/random'
import type { FallenWood, WoodForm, WoodSkin } from '../layout'
import { placeIn, type Frame, type Place } from '../site'
import { terrainHeight } from '../terrain'
import type { BranchNode } from '../treeSkeleton'

/** The end of a log that somebody sawed through. */
export interface CutFace { readonly center: Vec3; readonly normal: Vec3; readonly r: number; /** 0 = still yellow, 1 = grey and full of moss. */ readonly age: number }

export interface WoodLook { readonly moss?: number; readonly skin?: WoodSkin; readonly solid?: boolean; readonly rough?: number; readonly form?: WoodForm }

export const wood = (nodes: readonly BranchNode[], { moss = 0.3, solid = true, skin, rough, form }: WoodLook = {}): FallenWood => ({
  nodes, moss, solid, ...(skin ? { skin } : {}), ...(rough ? { rough } : {}), ...(form ? { form } : {}),
})

/** A place in the axes of a frame, `up` metres above the ground there. */
export const onGround = (frame: Frame, [a, b]: Place, up = 0): Vec3 => {
  const [x, z] = placeIn(frame, a, b)
  return vec3(x, terrainHeight(x, z) + up, z)
}

/** Straight piece of wood between two points. */
export const pole = (a: Vec3, b: Vec3, r0: number, r1: number, look: WoodLook = {}): FallenWood => wood([{ ...a, r: r0 }, { ...b, r: r1 }], look)

export interface Lying extends WoodLook {
  readonly from: Place
  readonly to: Place
  readonly r: readonly [number, number]
  /** Lift above the ground at both ends, metres. */
  readonly lift?: readonly [number, number]
  /** How far it bends to one side in the middle, metres. */
  readonly bow?: number
  readonly parts?: number
  /** Whether it broke at its first and at its last end. Others are cut or rotted off straight. */
  readonly broken?: readonly [boolean, boolean]
}

/** A trunk does not bend over a rise: it rests on the highest ground below it, sunk in by this share. */
const SUNK_IN = 0.3
/** Broken ends are splintered: they get thin over this length, in thicknesses of the trunk. */
const SPLINTERS = [[0.35, 0.8], [0.75, 0.45], [1, 0.14]] as const

/** Shorter pieces were cut for firewood, metres. Longer ones are trunks with what is left of their limbs. */
const TRUNK_FROM = 2.8

/** A trunk that lies on the ground. */
export const lying = (frame: Frame, { from, to, r, lift = [0, 0], bow = 0, parts = 10, broken, ...look }: Lying): FallenWood => {
  const [da, db] = [to[0] - from[0], to[1] - from[1]]
  const long = Math.hypot(da, db)
  const [start, end] = [onGround(frame, from), onGround(frame, to)]
  const line = (t: number): number => lerp(start.y, end.y, t)
  const highest = Math.max(...Array.from({ length: parts + 1 }, (_, i) => {
    const t = i / parts
    return onGround(frame, [from[0] + da * t, from[1] + db * t]).y - line(t)
  }))
  const nodes = Array.from({ length: parts + 1 }, (_, i): BranchNode => {
    const t = i / parts
    const aside = (bow * Math.sin(t * Math.PI)) / long
    const [x, z] = placeIn(frame, from[0] + da * t - db * aside, from[1] + db * t + da * aside)
    const thick = lerp(r[0], r[1], t) * (1 + 0.025 * Math.sin(i * 2.3 + from[0]))
    return { x, z, y: line(t) + highest * (1 - SUNK_IN) + thick * 0.78 + lerp(lift[0], lift[1], t), r: thick }
  })
  return wood([...(broken?.[0] ? splintered(nodes[0]!, nodes[1]!).toReversed() : []), ...nodes, ...(broken?.[1] ? splintered(nodes.at(-1)!, nodes.at(-2)!) : [])], { ...look, ...(long > TRUNK_FROM ? { form: 'trunk' } : {}) })
}

const splintered = (end: BranchNode, before: BranchNode): readonly BranchNode[] => {
  const out = normalize(sub(end, before))
  return SPLINTERS.map(([along, thin]) => ({ ...add(end, scale(out, along * end.r * 1.3)), r: end.r * thin }))
}

/** How much wider a stump is where it stands in the ground, as a share, and how far up that reaches, metres. */
const FLARE = { much: 0.6, height: 0.11 } as const

/** What is left of a tree that was cut or broke off. The wider foot stands in the ground. */
export const stump = (frame: Frame, place: Place, r: number, height: number, look: WoodLook = {}, lean: Place = [0, 0]): FallenWood => {
  const foot = onGround(frame, place)
  const parts = 8
  return wood(Array.from({ length: parts + 1 }, (_, i): BranchNode => {
    const up = lerp(-0.2, height, i / parts)
    const [dx, dz] = [lean[0] * Math.max(0, up), lean[1] * Math.max(0, up)]
    return { x: foot.x + dx, y: foot.y + up, z: foot.z + dz, r: r * (1 + FLARE.much * Math.exp(-Math.max(0, up) / FLARE.height)) }
  }), { rough: 0.14, ...look })
}

export const cutOf = ({ nodes }: FallenWood, end: 'first' | 'last', age: number): CutFace => {
  const [tip, before] = end === 'first' ? [nodes[0]!, nodes[1]!] : [nodes.at(-1)!, nodes.at(-2)!]
  const normal = normalize(sub(tip, before))
  return { center: add(tip, scale(normal, 0.004)), normal, r: tip.r, age }
}

/** Dry sticks thrown on a heap. */
export const brush = (frame: Frame, [a, b]: Place, count: number, reach: number, random: Random): readonly FallenWood[] => Array.from({ length: count }, () => {
  const [pa, pb] = [a + between(random, -reach, reach), b + between(random, -reach, reach) * 0.7]
  const yaw = between(random, 0, Math.PI)
  const [long, arch, r] = [between(random, 1, 2.6), between(random, 0.1, 0.55), between(random, 0.008, 0.024)]
  const parts = 7
  return wood(Array.from({ length: parts + 1 }, (_, i): BranchNode => {
    const t = i / parts
    const spot = onGround(frame, [pa + Math.cos(yaw) * long * (t - 0.5), pb + Math.sin(yaw) * long * (t - 0.5) + Math.sin(t * 5 + arch * 9) * 0.07])
    return { ...spot, y: spot.y + 0.04 + arch * Math.sin(Math.PI * Math.min(1, t * 0.9 + 0.08)), r: r * lerp(1, 0.3, t) }
  }), { moss: 0, solid: false, form: 'bough' })
})
