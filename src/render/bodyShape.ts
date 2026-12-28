import { lerp, smoothstep } from '../core/math'
import { noise2 } from '../core/noise'
import { HEEL_EDGE } from '../player/footRoll'
import { BODY, BOOT_SIZE, TOES, type Bone, type Side } from '../player/skeleton'
import { cut, egg, limb, union, type Point } from './shapes'
import { openness, surfaceNet, type Box, type Shape, type Surface } from './surfaceNets'

/** What covers a part, or `skin` where nothing does; the shaders know it by number. From `hat` on it belongs to the head, which has shaders of its own. */
export const CLOTH = { jacket: 0, trousers: 1, boots: 2, gloves: 3, straps: 4, hood: 5, shirt: 6, down: 7, skin: 8, pack: 9, hat: 10, cap: 11, scarf: 12, eyes: 13 } as const
export type Cloth = (typeof CLOTH)[keyof typeof CLOTH]
/**
 * Joints that only the picture has: nobody else needs to know how a hood gets over a head, or how a bare arm bends and turns.
 * `elbow` is bent half as far as the elbow, `midArm` and `lowArm` turn with the hand, half and all of the way.
 */
export const ARM_JOINTS = ['elbow', 'midArm', 'lowArm'] as const
export type ArmJoint = `${Side}:${(typeof ARM_JOINTS)[number]}`
export type Joint = Bone | ArmJoint | 'hood'
/** A corner follows up to two bones; the second one with the given share. */
export type Follow = readonly [bone: Joint, next: Joint, share: number]
/**
 * Four numbers for the shader of a cloth. On a glove: how far along its finger a corner is, where the two outer joints of that finger
 * are, and the way from its middle plane. On bare skin: how many joints along its finger, the way across it as a share of its radius,
 * and the way from its middle plane. On a hood: how far it is behind the front edge, and how much light
 * a scarf would leave. On shirts and down jackets: 1 on the sleeves, 2 on the collar.
 */
export type Detail = readonly [number, number, number, number]

export interface Part {
  readonly surface: Surface
  readonly cloth: Cloth
  readonly follow: (x: number, y: number, z: number) => Follow
  readonly detail?: (x: number, y: number, z: number) => Detail
  /** One number for each corner: 0 in a gap, 1 in the open. */
  readonly open: Float32Array
}
/** Makes some parts of a larger shape. */
export type Parts = () => readonly Part[]

interface Plan extends Pick<Part, 'cloth' | 'follow' | 'detail'> {
  readonly shape: Shape
  readonly box: Box
  readonly cell: number
  /** Other parts that are close, and keep the light away. */
  readonly beside?: Shape
  /** What lies inside of this is never seen. */
  readonly cover?: Shape
}
export const make = ({ shape, box, cell, cloth, follow, detail, beside, cover }: Plan): Part => {
  const surface = surfaceNet(shape, box, cell, cover)
  const around: Shape = beside ? (x, y, z) => Math.min(shape(x, y, z), beside(x, y, z)) : shape
  return { surface, cloth, follow, ...(detail && { detail }), open: openness(surface, around) }
}

const HIP = BODY.hip.x
/** Sizes of the cells, metres. */
const CELL = { boot: 0.0095, trousers: 0.0125, seat: 0.018, pack: 0.03 } as const

/** Folds of thick cloth: round ridges with sharp valleys between them. They run askew across the limb and gather at `joints`. */
export const folds = (x: number, y: number, z: number, joints: readonly number[], depth: number): number => {
  const near = joints.reduce((most, joint) => Math.max(most, Math.exp(-(((y - joint) / 0.075) ** 2))), 0)
  const large = 1 - Math.abs(noise2(y * 24 + z * 9 + x * 4, x * 5 - z * 4 + 3.7))
  const small = 1 - Math.abs(noise2(y * 55 - z * 16, x * 9 + z * 8 + 8.1))
  return (large ** 3 * 0.75 + small ** 3 * 0.25) * depth * (0.3 + 0.7 * near)
}

/** Share of the lower one of two bones that meet at a height. */
export const below = (y: number, joint: number, width: number): number => smoothstep(joint + width, joint - width, y)

/** Half the width and half the depth of the jacket at some heights, metres. It gets wider toward the hem, where the legs need room. */
const JACKET: readonly (readonly [y: number, width: number, depth: number])[] = [
  [0.78, 0.216, 0.15], [0.94, 0.198, 0.132], [1.12, 0.157, 0.099], [1.26, 0.166, 0.104], [1.37, 0.145, 0.09], [1.44, 0.082, 0.074], [1.5, 0.074, 0.07],
]
const jacketAt = (y: number): readonly [number, number] => {
  const above = JACKET.findIndex(([height]) => height > y)
  const next = above < 0 ? JACKET.length - 1 : Math.max(1, above)
  const [a, b] = [JACKET[next - 1]!, JACKET[next]!]
  const t = smoothstep(a[0], b[0], y)
  return [lerp(a[1], b[1], t), lerp(a[2], b[2], t)]
}
const shoulderLine = limb([-0.165, 1.385, 0], 0.062, [0.165, 1.385, 0], 0.062)
/** Below the waist the body is further back, metres. */
const SEAT_BACK = 0.01
/** What a jacket is made around. */
export const trunk: Shape = (x, y, z) => {
  const [width, depth] = jacketAt(y)
  return union((Math.hypot(x / width, (z - SEAT_BACK * smoothstep(1.12, 0.92, y)) / depth) - 1) * depth, shoulderLine(x, y, z), 0.05)
}
export const alongSpine: Part['follow'] = (_, y) => ['chest', 'pelvis', below(y, BODY.waist - 0.02, 0.12)]
/** The top of whatever is worn on the chest: the neck comes out of it. */
export const TOP = 1.455

/** The lower edge of jackets and shirts. */
export const HEM = 0.84

const BOOT_TOP = 0.37
/** Trousers lie so much closer under the jacket, metres: with all their folds they came through it at the hips. */
const TUCKED = 0.014
const upperLeg = limb([HIP, 0.92, 0], 0.092, [HIP, BODY.knee, 0], 0.066)
const lowerLeg = limb([HIP, BODY.knee, 0], 0.066, [HIP, 0.28, 0.004], 0.054)
/** The trousers are tucked into the boots, and gather above them. */
const legShape: Shape = (x, y, z) => {
  const gathered = 0.007 * Math.exp(-(((y - BOOT_TOP - 0.035) / 0.03) ** 2))
  const tucked = TUCKED * smoothstep(HEM - 0.02, HEM + 0.02, y)
  return union(upperLeg(x, y, z), lowerLeg(x, y, z), 0.03) + folds(x, y, z, [BODY.knee, BOOT_TOP + 0.04, 0.88], 0.015) - gathered + tucked
}
const trouserLeg = (): Part => make({
  shape: legShape, beside: bootShape, cloth: CLOTH.trousers, cell: CELL.trousers, box: { min: [HIP - 0.12, 0.2, -0.12], max: [HIP + 0.12, 1.04, 0.12] },
  follow: (_, y) => (y > 0.75 ? ['pelvis', 'right:thigh', below(y, 0.93, 0.07)] : ['right:thigh', 'right:shin', below(y, BODY.knee, 0.07)]),
})

/** What somebody sits on: it stays with the pelvis. The jacket hides it, until its owner bends down and would end in a flat hem without it. */
const halfSeat = limb([0.05, 0.92, 0.014], 0.1, [0.068, 0.878, 0.02], 0.1)
const seat = (): Part => make({
  shape: (x, y, z) => union(halfSeat(x, y, z), halfSeat(-x, y, z), 0.09) + folds(x, y, z, [0.9], 0.005), cloth: CLOTH.trousers, cell: CELL.seat,
  follow: () => ['pelvis', 'pelvis', 0], box: { min: [-0.21, 0.74, -0.13], max: [0.21, 1.06, 0.16] },
})

/** The sole bends over this much of its length to each side of the joint, metres. */
const SOLE_BENDS = 0.03
/**
 * The sole of a boot, metres: how thick it is, how far its tip is off the ground, and the hollow below the arch of the foot, which
 * leaves a heel standing: so deep, around this place ahead (-) of the ankle, over this length.
 */
export const SOLE_PLATE = { top: 0.024, spring: 0.01, arch: 0.007, archAt: -0.052, archLong: 0.028 } as const
/** Rubber boots: the right thing to wear in a stream. They are narrowest around the ankle. */
const shaft = limb([HIP, 0.42, 0.006], 0.072, [HIP, 0.14, 0.004], 0.047)
const heel = limb([HIP, 0.125, 0.006], 0.045, [HIP, 0.046, 0.032], 0.044)
/**
 * The foot is low over the toes and widest at the ball. Whoever kicks sees it from above, in line with the shaft: a foot as round
 * as that one, and narrower than the ankle, looked like the end of a stump.
 */
const instep = limb([HIP, 0.092, -0.02], 0.044, [HIP + 0.002, 0.04, -0.105], 0.037)
const toeBox = egg([HIP - 0.001, 0.034, -0.138], [0.046, 0.034, 0.049])
/** Parts of the boot melt into each other over this distance, metres. More of it makes the ankle thick. */
const MELTS = 0.03
/** The sole from above: narrow below the heel, widest below the ball, and with its tip toward the other foot. Radii in metres. */
const OUTLINE = { heel: 0.046, ball: BOOT_SIZE.width / 2, ballAt: -TOES.ahead, tip: 0.048 } as const
const heelToBall = limb([HIP, 0, BOOT_SIZE.heel - OUTLINE.heel], OUTLINE.heel, [HIP + 0.003, 0, OUTLINE.ballAt], OUTLINE.ball)
const ballToTip = limb([HIP + 0.003, 0, OUTLINE.ballAt], OUTLINE.ball, [HIP - 0.004, 0, OUTLINE.tip - BOOT_SIZE.tip], OUTLINE.tip)
const soleOutline = (x: number, z: number): number => Math.min(heelToBall(x, 0, z), ballToTip(x, 0, z))
/** The sole begins to rise toward the tip this far ahead of the ankle, metres. */
const SPRING_FROM = 0.125
/**
 * Height of the underside of the sole above flat ground. Behind the ankle it is as round as the edge that a walker comes down on:
 * a square heel went into the ground with every step.
 */
const underSole = (z: number): number => {
  const { spring, arch, archAt, archLong } = SOLE_PLATE
  const { behind, radius } = HEEL_EDGE
  const rolled = radius - Math.sqrt(Math.max(0, radius * radius - Math.max(0, z - behind) ** 2))
  return 0.002 + rolled + spring * smoothstep(-SPRING_FROM, -BOOT_SIZE.tip, z) ** 2 + arch * Math.exp(-(((z - archAt) / archLong) ** 2))
}
const bootShape: Shape = (x, y, z) => {
  // A thick rim at the top, and soft dents where the ankle bends.
  const rim = 0.004 * smoothstep(BOOT_TOP - 0.026, BOOT_TOP - 0.02, y)
  const upper = union(union(shaft(x, y, z), heel(x, y, z), MELTS), union(instep(x, y, z), toeBox(x, y, z), MELTS), MELTS)
  const rubber = upper - rim + folds(x, y, z, [0.15], 0.006) * smoothstep(0.05, 0.1, y)
  // The sole stands out all around, with an edge that is seen from above.
  const sole = cut(soleOutline(x, z), y - SOLE_PLATE.top, 0.004)
  return cut(cut(union(rubber, sole, 0.006), y - BOOT_TOP, 0.008), underSole(z) - y, 0.006)
}
const boot = (): Part => make({
  shape: bootShape, beside: legShape, cloth: CLOTH.boots, cell: CELL.boot, box: { min: [HIP - 0.1, -0.02, -BOOT_SIZE.tip - 0.03], max: [HIP + 0.1, BOOT_TOP + 0.03, 0.11] },
  // The sole bends below the ball of the foot, the shaft around the ankle.
  follow: (_, y, z) => (z < -TOES.ahead + SOLE_BENDS ? ['right:foot', 'right:toes', smoothstep(SOLE_BENDS, -SOLE_BENDS, z + TOES.ahead)] : ['right:shin', 'right:foot', below(y, 0.125, 0.045)]),
})

export const moved = (surface: Surface, by: Point): Surface => ({ ...surface, position: surface.position.map((v, i) => v + by[i % 3]!) })

const otherSide = (bone: Joint): Joint => bone.replace(/^right:/, 'left:' satisfies `${Side}:`) as Joint
/** The left half of the body is the mirror image of the right one. */
export const mirrored = ({ surface, cloth, follow, detail, open }: Part): Part => {
  const flip = (v: number, i: number): number => (i % 3 === 0 ? -v : v)
  return {
    cloth, open, ...(detail && { detail: (x, y, z) => detail(-x, y, z) }), surface: { position: surface.position.map(flip), normal: surface.normal.map(flip), index: surface.index.map((_, i, all) => all[i % 3 === 0 ? i : i % 3 === 1 ? i + 1 : i - 1]!) },
    follow: (x, y, z) => { const [a, b, share] = follow(-x, y, z); return [otherSide(a), otherSide(b), share] },
  }
}

export const bothSides = (parts: readonly Part[]): readonly Part[] => parts.flatMap((part) => [part, mirrored(part)])

/** Trousers and boots. */
export const legParts = (): readonly Part[] => [seat(), ...bothSides([trouserLeg(), boot()])]

/** The backpack. Of their own one players only see the shadow. */
export const backpack = (): Part => make({
  shape: (x, y, z) => Math.hypot(Math.max(0, Math.abs(x) - 0.1), Math.max(0, Math.abs(y - 1.2) - 0.18), Math.max(0, Math.abs(z - 0.2) - 0.04)) - 0.055,
  box: { min: [-0.22, 0.9, 0.04], max: [0.22, 1.5, 0.36] }, cell: CELL.pack, cloth: CLOTH.pack, follow: () => ['chest', 'chest', 0],
})
