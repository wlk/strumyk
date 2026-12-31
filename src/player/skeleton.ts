import { add, cross, dot, driven, length, normalize, quatFromAxes, scale, sub, vec3, type Muscles, type Quat, type Vec3 } from '../core/math'
import { signOf, SIDES, type Side } from '../core/side'

export { signOf, SIDES, type Side }

/**
 * Joints of a person of about 1.75 m who stands upright with hanging arms. Metres: x to the right, y up from the
 * ground, -z ahead. Everything about the body, its shape as well as its movement, follows from these.
 */
export const BODY = {
  hip: { x: 0.095, y: 0.93 }, knee: 0.51, ankle: 0.1,
  /** `neck` is the top of the back, `throat` the middle of the bend above it, and the head turns on `head`. */
  waist: 1.13, neck: 1.43, throat: 1.475, head: 1.54,
  shoulder: { x: 0.18, y: 1.385 }, elbow: 1.1, wrist: 0.84,
} as const
export const THIGH = BODY.hip.y - BODY.knee
export const SHIN = BODY.knee - BODY.ankle
/** The middle of the sole lies this far ahead of the ankle. */
export const SOLE = 0.056
/**
 * Both ends of a boot, seen from the ankle, and its width at the ball of the foot, metres. The heel ends where the round edge ends
 * that it rolls over (`HEEL_EDGE` in `footRoll.ts`), and steps and kicks count on the tip: a longer boot goes into what it meets.
 */
export const BOOT_SIZE = { heel: 0.077, tip: 0.193, width: 0.11 } as const
/** The joint of the toes, seen from the ankle above flat ground: a foot bends there when the heel is lifted. */
export const TOES = { ahead: 0.115, up: 0.03 } as const
/** The middle of an eye. It sees with its front, which is `r` further ahead. */
export const EYE = { x: 0.03025, y: 1.64, ahead: 0.0853, r: 0.0147 } as const
export const UPPER_ARM = BODY.shoulder.y - BODY.elbow
export const FOREARM = BODY.elbow - BODY.wrist

/** Three joints for each finger, the thumb first. */
export const FINGERS = 5
export const PHALANGES = 3
type FingerBone = `finger${number}${number}`
type LimbBone = 'upperArm' | 'foreArm' | 'hand' | 'thigh' | 'shin' | 'foot' | 'toes' | FingerBone
type FaceBone = 'eye' | 'lid'
export type Bone = 'pelvis' | 'chest' | 'neck' | 'head' | `${Side}:${LimbBone | FaceBone}`
const LIMBS: readonly LimbBone[] = ['upperArm', 'foreArm', 'hand', 'thigh', 'shin', 'foot', 'toes']
export const fingerBone = (side: Side, finger: number, joint: number): Bone => `${side}:finger${finger}${joint}`

export const BONES: readonly Bone[] = [
  'pelvis', 'chest', 'neck', 'head',
  ...SIDES.flatMap((side): Bone[] => [
    `${side}:eye`, `${side}:lid`,
    ...LIMBS.map((limb): Bone => `${side}:${limb}`),
    ...Array.from({ length: FINGERS * PHALANGES }, (_, i) => fingerBone(side, Math.floor(i / PHALANGES), i % PHALANGES)),
  ]),
]

/** Place and turn of a bone, compared with the upright person above. */
export interface BonePose { readonly position: Vec3; readonly rotation: Quat }
export type FigurePose = ReadonlyMap<Bone, BonePose>

/** The hand hangs with the fingers down, the thumb ahead and the palm toward the body. */
interface Finger { readonly base: Vec3; readonly direction: Vec3; readonly lengths: readonly [number, number, number]; readonly radius: number }
/** The shape is made with spread fingers, so that they do not grow together; the pose closes them. */
const finger = (z: number, y: number, fan: number, lengths: Finger['lengths'], radius: number): Finger =>
  ({ base: vec3(0, y, z), direction: vec3(0, -Math.cos(fan), Math.sin(fan)), lengths, radius })

/** Right hand, seen from the wrist. The palm faces -x. */
export const HAND: readonly Finger[] = [
  { base: vec3(-0.008, -0.026, -0.03), direction: normalize(vec3(-0.3, -0.7, -0.62)), lengths: [0.04, 0.033, 0.028], radius: 0.0125 },
  finger(-0.0325, -0.092, -0.2, [0.042, 0.027, 0.022], 0.0102),
  finger(-0.0105, -0.097, -0.06, [0.046, 0.03, 0.023], 0.0104),
  finger(0.011, -0.094, 0.08, [0.043, 0.028, 0.022], 0.0101),
  finger(0.0315, -0.086, 0.22, [0.034, 0.022, 0.02], 0.0092),
]

/** Direction with a right angle to `axis`, as close to `wanted` as possible. */
export const square = (wanted: Vec3, axis: Vec3): Vec3 => {
  const flat = sub(wanted, scale(axis, dot(wanted, axis)))
  if (length(flat) > 1e-4) return normalize(flat)
  return normalize(cross(axis, Math.abs(axis.y) < 0.9 ? vec3(0, 1, 0) : vec3(1, 0, 0)))
}

/** From one direction to another around this line, radians. */
export const angleAround = (line: Vec3, from: Vec3, to: Vec3): number => {
  const front = square(from, line)
  return Math.atan2(dot(to, cross(line, front)), dot(to, front))
}
/** Turned by this angle around the line, from where `from` points: at right angles to it. */
export const turnedAround = (line: Vec3, from: Vec3, angle: number): Vec3 => {
  const front = square(from, line)
  return add(scale(front, Math.cos(angle)), scale(cross(line, front), Math.sin(angle)))
}
/** A knee or an elbow: where it points, and how fast it swings around the line between the ends of its limb, radians per second. */
export interface Hinge { readonly points: Vec3; readonly speed: number }
/** The same a moment later, on the way to where it should point. */
export const hingeOn = (line: Vec3, { points, speed }: Hinge, wished: Vec3, muscles: Muscles, dt: number): Hinge => {
  const turn = driven({ at: 0, speed }, angleAround(line, points, wished), muscles, dt)
  return { points: turnedAround(line, points, turn.at), speed: turn.speed }
}

/** A bone that hung straight down now points along `down`, with its front turned toward `front`. */
export const boneAlong = (position: Vec3, down: Vec3, front: Vec3): BonePose => {
  const y = scale(normalize(down), -1)
  const z = scale(square(front, y), -1)
  return { position, rotation: quatFromAxes(cross(y, z), y, z) }
}

export interface Bend { readonly joint: Vec3; readonly end: Vec3 }

/** Knee or elbow between two fixed points. It points toward `pole`; what is too far away is not reached. */
export const bend = (from: Vec3, to: Vec3, upper: number, lower: number, pole: Vec3): Bend => {
  const way = sub(to, from)
  const direction = normalize(way)
  const reach = Math.min(Math.max(length(way), Math.abs(upper - lower) + 0.02), (upper + lower) * 0.998)
  const along = (upper * upper - lower * lower + reach * reach) / (2 * reach)
  const out = Math.sqrt(Math.max(0, upper * upper - along * along))
  return { joint: add(from, add(scale(direction, along), scale(square(pole, direction), out))), end: add(from, scale(direction, reach)) }
}
