import { clamp01, lerp, smoothstep, vec3, type Vec3 } from '../core/math'
import { noise2 } from '../core/noise'
import { BODY, fingerBone, HAND, PHALANGES, square, TOES, type Bone, type Side } from '../player/skeleton'
import { openness, surfaceNet, type Box, type Shape, type Surface } from './surfaceNets'

/** Which cloth covers a part; the shader knows them by number. */
export const CLOTH = { jacket: 0, trousers: 1, boots: 2, gloves: 3, straps: 4 } as const
export type Cloth = (typeof CLOTH)[keyof typeof CLOTH]
/** A corner follows up to two bones; the second one with the given share. */
export type Follow = readonly [bone: Bone, next: Bone, share: number]
/** On a glove: how far along its finger a corner is, where the two outer joints of that finger are, and the way from its middle plane. */
export type Detail = readonly [along: number, middle: number, outer: number, aside: number]
const PLAIN: Detail = [0, 0, 0, 0]

export interface Part {
  readonly surface: Surface
  readonly cloth: Cloth
  readonly follow: (x: number, y: number, z: number) => Follow
  readonly detail: (x: number, y: number, z: number) => Detail
  /** One number for each corner: 0 in a gap, 1 in the open. */
  readonly open: Float32Array
}

interface Plan extends Pick<Part, 'cloth' | 'follow'> {
  readonly shape: Shape
  readonly box: Box
  readonly cell: number
  /** Other parts that are close, and keep the light away. */
  readonly beside?: Shape
}
const make = ({ shape, box, cell, cloth, follow, beside }: Plan): Part => {
  const surface = surfaceNet(shape, box, cell)
  const around: Shape = beside ? (x, y, z) => Math.min(shape(x, y, z), beside(x, y, z)) : shape
  return { surface, cloth, follow, detail: () => PLAIN, open: openness(surface, around) }
}

const [HIP, ARM] = [BODY.hip.x, BODY.shoulder.x]
/** Sizes of the cells: hands are close to the eyes. Metres. */
const CELL = { glove: 0.0038, sleeve: 0.0075, boot: 0.0095, straps: 0.0085, trousers: 0.0125, jacket: 0.018 } as const

const union = (a: number, b: number, soft: number): number => {
  const h = Math.max(soft - Math.abs(a - b), 0) / soft
  return Math.min(a, b) - h * h * soft * 0.25
}
const cut = (a: number, b: number, soft: number): number => -union(-a, -b, soft)

type Point = readonly [number, number, number]
/** A limb with round ends whose thickness changes from one end to the other. */
const limb = ([ax, ay, az]: Point, ra: number, [bx, by, bz]: Point, rb: number): Shape => {
  const [dx, dy, dz] = [bx - ax, by - ay, bz - az]
  const square = dx * dx + dy * dy + dz * dz
  return (x, y, z) => {
    const [px, py, pz] = [x - ax, y - ay, z - az]
    const t = clamp01((px * dx + py * dy + pz * dz) / square)
    return Math.hypot(px - dx * t, py - dy * t, pz - dz * t) - lerp(ra, rb, t)
  }
}

/** Folds of thick cloth: round ridges with sharp valleys between them. They run askew across the limb and gather at `joints`. */
const folds = (x: number, y: number, z: number, joints: readonly number[], depth: number): number => {
  const near = joints.reduce((most, joint) => Math.max(most, Math.exp(-(((y - joint) / 0.075) ** 2))), 0)
  const large = 1 - Math.abs(noise2(y * 24 + z * 9 + x * 4, x * 5 - z * 4 + 3.7))
  const small = 1 - Math.abs(noise2(y * 55 - z * 16, x * 9 + z * 8 + 8.1))
  return (large ** 3 * 0.75 + small ** 3 * 0.25) * depth * (0.3 + 0.7 * near)
}

/** Share of the lower one of two bones that meet at a height. */
const below = (y: number, joint: number, width: number): number => smoothstep(joint + width, joint - width, y)

const SLEEVE_END = BODY.wrist + 0.012
const upperSleeve = limb([ARM, BODY.shoulder.y, 0], 0.066, [ARM, BODY.elbow, 0], 0.053)
const lowerSleeve = limb([ARM, BODY.elbow, 0], 0.053, [ARM, BODY.wrist, 0], 0.041)
const sleeveShape: Shape = (x, y, z) => {
  const cuff = 0.003 * smoothstep(SLEEVE_END + 0.034, SLEEVE_END + 0.03, y)
  const loose = smoothstep(SLEEVE_END + 0.02, SLEEVE_END + 0.05, y)
  const cloth = union(upperSleeve(x, y, z), lowerSleeve(x, y, z), 0.02) + folds(x, y, z, [BODY.elbow, SLEEVE_END + 0.075], 0.0095) * loose - cuff
  return cut(cloth, SLEEVE_END - y, 0.007)
}
const sleeve = (): Part => make({
  shape: sleeveShape, beside: (x, y, z) => gloveShape(x - ARM, y - BODY.wrist, z), cloth: CLOTH.jacket, cell: CELL.sleeve,
  box: { min: [ARM - 0.09, SLEEVE_END - 0.02, -0.09], max: [ARM + 0.09, BODY.shoulder.y + 0.09, 0.09] },
  follow: (_, y) => ['right:upperArm', 'right:foreArm', below(y, BODY.elbow, 0.055)],
})

/** Half the width and half the depth of the jacket at some heights, metres. */
const JACKET: readonly (readonly [y: number, width: number, depth: number])[] = [
  [0.78, 0.202, 0.136], [0.94, 0.194, 0.128], [1.12, 0.157, 0.099], [1.26, 0.166, 0.104], [1.37, 0.145, 0.09], [1.44, 0.082, 0.074], [1.5, 0.074, 0.07],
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
const trunk: Shape = (x, y, z) => {
  const [width, depth] = jacketAt(y)
  return union((Math.hypot(x / width, (z - SEAT_BACK * smoothstep(1.12, 0.92, y)) / depth) - 1) * depth, shoulderLine(x, y, z), 0.05)
}
const alongSpine: Part['follow'] = (_, y) => ['chest', 'pelvis', below(y, BODY.waist - 0.02, 0.12)]
const TOP = 1.455

const HEM = 0.84
const jacketShape: Shape = (x, y, z) => cut(cut(trunk(x, y, z) + folds(x, y, z, [1.02, 0.86], 0.011), HEM - y, 0.012), y - TOP, 0.012)
const jacket = (): Part => make({
  shape: jacketShape, beside: strapShape, cloth: CLOTH.jacket, cell: CELL.jacket, follow: alongSpine, box: { min: [-0.27, HEM - 0.03, -0.18], max: [0.27, TOP + 0.04, 0.18] },
})

/** The straps of the backpack, over the right shoulder and down to the ribs. */
const strapShape: Shape = (x, y, z) => {
  const middle = 0.112 + 0.03 * smoothstep(1.3, 1.08, y)
  return cut(cut(Math.abs(trunk(x, y, z) - 0.0065) - 0.0075, Math.abs(x - middle) - 0.021, 0.005), 1.09 - y, 0.005)
}
const strap = (): Part => make({ shape: strapShape, cloth: CLOTH.straps, cell: CELL.straps, follow: alongSpine, box: { min: [0.05, 1.05, -0.17], max: [0.2, 1.5, 0.17] } })

const BOOT_TOP = 0.37
const upperLeg = limb([HIP, 0.92, 0], 0.092, [HIP, BODY.knee, 0], 0.066)
const lowerLeg = limb([HIP, BODY.knee, 0], 0.066, [HIP, 0.28, 0.004], 0.054)
/** The trousers are tucked into the boots, and gather above them. */
const legShape: Shape = (x, y, z) => {
  const gathered = 0.007 * Math.exp(-(((y - BOOT_TOP - 0.035) / 0.03) ** 2))
  return union(upperLeg(x, y, z), lowerLeg(x, y, z), 0.03) + folds(x, y, z, [BODY.knee, BOOT_TOP + 0.04, 0.88], 0.015) - gathered
}
const trouserLeg = (): Part => make({
  shape: legShape, beside: bootShape, cloth: CLOTH.trousers, cell: CELL.trousers, box: { min: [HIP - 0.12, 0.2, -0.12], max: [HIP + 0.12, 1.04, 0.12] },
  follow: (_, y) => (y > 0.75 ? ['pelvis', 'right:thigh', below(y, 0.93, 0.07)] : ['right:thigh', 'right:shin', below(y, BODY.knee, 0.07)]),
})

/** What somebody sits on: it stays with the pelvis. The jacket hides it, until its owner bends down and would end in a flat hem without it. */
const halfSeat = limb([0.05, 0.92, 0.014], 0.1, [0.068, 0.878, 0.02], 0.1)
const seat = (): Part => make({
  shape: (x, y, z) => union(halfSeat(x, y, z), halfSeat(-x, y, z), 0.09) + folds(x, y, z, [0.9], 0.005), cloth: CLOTH.trousers, cell: CELL.jacket,
  follow: () => ['pelvis', 'pelvis', 0], box: { min: [-0.21, 0.74, -0.13], max: [0.21, 1.06, 0.16] },
})

/** The sole bends over this much of its length to each side of the joint, metres. */
const SOLE_BENDS = 0.03
/** Rubber boots: the right thing to wear in a stream. */
const shaft = limb([HIP, 0.42, 0.006], 0.072, [HIP, 0.13, 0.004], 0.052)
const heel = limb([HIP, 0.12, 0.004], 0.05, [HIP, 0.045, 0.032], 0.046)
const instep = limb([HIP, 0.1, 0], 0.047, [HIP + 0.004, 0.048, -0.105], 0.046)
const toes = limb([HIP - 0.008, 0.046, -0.11], 0.044, [HIP + 0.008, 0.042, -0.148], 0.043)
const bootShape: Shape = (x, y, z) => {
  // A thick rim at the top, a sole that stands out, and soft dents where the ankle bends.
  const rim = 0.004 * smoothstep(BOOT_TOP - 0.026, BOOT_TOP - 0.02, y) + 0.0055 * smoothstep(0.026, 0.021, y)
  const body = union(union(shaft(x, y, z), heel(x, y, z), 0.05), union(instep(x, y, z), toes(x, y, z), 0.03), 0.045)
  return cut(cut(body - rim + folds(x, y, z, [0.15], 0.006) * smoothstep(0.05, 0.1, y), y - BOOT_TOP, 0.008), 0.002 - y, 0.008)
}
const boot = (): Part => make({
  shape: bootShape, beside: legShape, cloth: CLOTH.boots, cell: CELL.boot, box: { min: [HIP - 0.1, -0.02, -0.22], max: [HIP + 0.1, BOOT_TOP + 0.03, 0.11] },
  // The sole bends below the ball of the foot, the shaft around the ankle.
  follow: (_, y, z) => (z < -TOES.ahead + SOLE_BENDS ? ['right:foot', 'right:toes', smoothstep(SOLE_BENDS, -SOLE_BENDS, z + TOES.ahead)] : ['right:shin', 'right:foot', below(y, 0.125, 0.045)]),
})

/** Distance along a finger and beside it. */
const besideFinger = ({ base, direction }: { readonly base: Vec3; readonly direction: Vec3 }, x: number, y: number, z: number): readonly [number, number] => {
  const [px, py, pz] = [x - base.x, y - base.y, z - base.z]
  const along = px * direction.x + py * direction.y + pz * direction.z
  return [along, Math.hypot(px - direction.x * along, py - direction.y * along, pz - direction.z * along)]
}
const total = (lengths: readonly number[]): number => lengths.reduce((sum, l) => sum + l, 0)

/** A finger of a glove: thicker at its joints, thinner between them. */
const gloveFinger = (n: number): Shape => {
  const finger = HAND[n]!
  const { base, direction, lengths, radius } = finger
  const l = total(lengths) - radius * 0.8
  const straight = limb([base.x, base.y, base.z], radius * 1.08, [base.x + direction.x * l, base.y + direction.y * l, base.z + direction.z * l], radius * 0.8)
  const joints = [lengths[0], lengths[0] + lengths[1]]
  return (x, y, z) => {
    const [along] = besideFinger(finger, x, y, z)
    return joints.reduce((d, joint) => d - 0.0011 * Math.exp(-(((along - joint) / 0.0065) ** 2)), straight(x, y, z))
  }
}
const gloveFingers = HAND.map((_, n) => gloveFinger(n))
const palmParts = HAND.slice(1).map(({ base }) => limb([0.001, -0.022, base.z * 0.62], 0.0155, [base.x + 0.001, base.y + 0.004, base.z], 0.0128))
/** The four knuckles, on the back of the hand. */
const knuckles = HAND.slice(1).map(({ base }) => limb([0.0065, base.y + 0.009, base.z], 0.0092, [0.0045, base.y + 0.022, base.z * 0.9], 0.0075))
/** The two cushions of the palm. */
const cushions = [limb([-0.006, -0.02, -0.014], 0.0155, [-0.0125, -0.05, -0.0275], 0.014), limb([-0.006, -0.03, 0.017], 0.012, [-0.006, -0.066, 0.024], 0.0105)]
const wrist = limb([0, 0.05, 0], 0.03, [0, -0.02, 0], 0.0215)

/** A work glove. Around the wrist, with the hand hanging down. */
const gloveShape: Shape = (x, y, z) => {
  // Far from the hand nobody asks for the exact distance.
  if (y > 0.12 || y < -0.24) return 0.03
  let hand = palmParts.reduce((d, part) => union(d, part(x, y, z), 0.014), wrist(x, y, z * 0.84))
  hand = knuckles.reduce((d, part) => union(d, part(x, y, z), 0.008), hand)
  hand = cushions.reduce((d, part) => union(d, part(x, y, z), 0.013), hand)
  const leather = noise2(y * 85 + z * 38, x * 60 + z * 47) * 0.0009
  // Fingers join the hand softly, but not each other.
  return gloveFingers.reduce((d, part, n) => Math.min(d, union(hand, part(x, y, z), n === 0 ? 0.017 : 0.008)), hand) + leather
}

/** The finger that a place on the glove belongs to, and how far along it that is. */
const fingerAt = (x: number, y: number, z: number): readonly [finger: number, along: number] => {
  const [n, along] = HAND.reduce<readonly [number, number, number]>((best, one, i) => {
    const [distance, aside] = besideFinger(one, x, y, z)
    const off = Math.hypot(aside, Math.min(0, distance), Math.max(0, distance - total(one.lengths))) - one.radius
    return off < best[2] ? [i, distance, off] : best
  }, [1, 0, Infinity])
  return [n, along]
}

const followHand: Part['follow'] = (x, y, z) => {
  const [n, along] = fingerAt(x, y, z)
  if (y > -0.012) return ['right:hand', 'right:foreArm', smoothstep(-0.012, 0.03, y)]
  const { lengths } = HAND[n]!
  const width = 0.008
  if (along < lengths[0] / 2) return ['right:hand', fingerBone('right', n, 0), smoothstep(-width, width, along)]
  const joint = along < lengths[0] + lengths[1] / 2 ? 1 : PHALANGES - 1
  const place = joint === 1 ? lengths[0] : lengths[0] + lengths[1]
  return [fingerBone('right', n, joint - 1), fingerBone('right', n, joint), smoothstep(place - width, place + width, along)]
}

const gloveDetail: Part['detail'] = (x, y, z) => {
  const [n, along] = fingerAt(x, y, z)
  const { base, direction, lengths } = HAND[n]!
  // The seams run along the sides. Those of the thumb begin where it leaves the hand.
  const back = square(vec3(1, 0, 0), direction)
  const aside = n > 0 || along < 0.012 ? x : (x - base.x) * back.x + (y - base.y) * back.y + (z - base.z) * back.z
  return [along, lengths[0], lengths[0] + lengths[1], aside]
}

const glove = (): Part => {
  const part = make({
    shape: gloveShape, beside: (x, y, z) => sleeveShape(x + ARM, y + BODY.wrist, z), cloth: CLOTH.gloves, cell: CELL.glove, follow: followHand,
    box: { min: [-0.075, -0.215, -0.11], max: [0.045, 0.085, 0.085] },
  })
  return {
    ...part, surface: moved(part.surface, [ARM, BODY.wrist, 0]),
    follow: (x, y, z) => followHand(x - ARM, y - BODY.wrist, z), detail: (x, y, z) => gloveDetail(x - ARM, y - BODY.wrist, z),
  }
}

const moved = (surface: Surface, by: Point): Surface => ({ ...surface, position: surface.position.map((v, i) => v + by[i % 3]!) })

const otherSide = (bone: Bone): Bone => bone.replace(/^right:/, 'left:' satisfies `${Side}:`) as Bone
/** The left half of the body is the mirror image of the right one. */
const mirrored = ({ surface, cloth, follow, detail, open }: Part): Part => {
  const flip = (v: number, i: number): number => (i % 3 === 0 ? -v : v)
  return {
    cloth, open, detail: (x, y, z) => detail(-x, y, z), surface: { position: surface.position.map(flip), normal: surface.normal.map(flip), index: surface.index.map((_, i, all) => all[i % 3 === 0 ? i : i % 3 === 1 ? i + 1 : i - 1]!) },
    follow: (x, y, z) => { const [a, b, share] = follow(-x, y, z); return [otherSide(a), otherSide(b), share] },
  }
}

/** Everything the player can see of their own body. */
export const bodyParts = (): readonly Part[] => [jacket(), seat(), ...[sleeve(), glove(), strap(), trouserLeg(), boot()].flatMap((part) => [part, mirrored(part)])]

/** Head with a woollen hat, and the backpack: only their shadows are ever seen. */
export const shadowParts = (): readonly Part[] => {
  const head = limb([0, 1.5, 0], 0.07, [0, 1.655, -0.015], 0.115)
  const pack: Shape = (x, y, z) => Math.hypot(Math.max(0, Math.abs(x) - 0.1), Math.max(0, Math.abs(y - 1.2) - 0.18), Math.max(0, Math.abs(z - 0.2) - 0.04)) - 0.055
  return [make({ shape: (x, y, z) => Math.min(head(x, y, z), pack(x, y, z)), box: { min: [-0.22, 0.9, -0.2], max: [0.22, 1.84, 0.36] }, cell: 0.03, cloth: CLOTH.jacket, follow: () => ['chest', 'chest', 0] })]
}
