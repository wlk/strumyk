import { add, clamp01, cross, lerp, lerp3, normalize, quatBetween, quatFromAxes, quatFromAxis, quatInverse, quatMix, quatMultiply, rotate, scale, sub, vec3, type Quat, type Vec3 } from '../core/math'
import { fingerBone, HAND, PHALANGES, signOf, type Bone, type BonePose, type Side } from './skeleton'

export type Triple = readonly [number, number, number]
/** Bend of the three joints of every finger, radians, the thumb first: its joints go from 0, spread, to 1, closed over the fingers. */
export type FingerBends = readonly [Triple, Triple, Triple, Triple, Triple]

/** Where a hand is and what its fingers do. The place is that of the wrist. */
export interface HandPose extends BonePose {
  readonly fingers: FingerBends
  /** Where the elbow points, if not down and outward: a direction in the world. */
  readonly elbow?: Vec3
}

/** Turn of a hand whose fingers point along `fingers` and whose palm faces `palm`; both at right angles. */
export const handTurn = (side: Side, fingers: Vec3, palm: Vec3): Quat => {
  const x = scale(palm, -signOf(side))
  const y = scale(fingers, -1)
  return quatFromAxes(x, y, cross(x, y))
}

/** A thumb closed this far, 0..1, and fingers bent like this, the first to the little one so many times as much. */
const handWith = (thumb: number, [a, b, c]: Triple, [first, middle, ring, little]: readonly [number, number, number, number]): FingerBends => {
  const finger = (more: number): Triple => [a * more, b * more, c * more]
  return [[thumb, thumb, thumb], finger(first), finger(middle), finger(ring), finger(little)]
}
/** A hand that does nothing closes more from finger to finger, and its thumb lies beside the first one. */
export const RELAXED = handWith(0.4, [0.36, 0.58, 0.3], [0.7, 0.94, 1.1, 1.22])
/** The hand of a runner: closed, with the thumb on the side of the first finger. Further closed it would go through that finger. */
const ON_THE_FINGER: Triple = [0.55, 0.5, 0.8]
const CLOSED = handWith(1, [1.42, 1.7, 0.95], [1, 1, 1, 1])
export const LOOSE_FIST: FingerBends = [ON_THE_FINGER, CLOSED[1], CLOSED[2], CLOSED[3], CLOSED[4]]
/** Ready to close, with nothing to lie on. */
export const HALF_CLOSED = handWith(0.5, [0.5, 0.6, 0.4], [1, 1, 1, 1])

const mixTriple = (a: Triple, b: Triple, t: number): Triple => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]
export const mixBends = (a: FingerBends, b: FingerBends, t: number): FingerBends =>
  [mixTriple(a[0], b[0], t), mixTriple(a[1], b[1], t), mixTriple(a[2], b[2], t), mixTriple(a[3], b[3], t), mixTriple(a[4], b[4], t)]

export const mixHands = (a: HandPose, b: HandPose, t: number): HandPose => {
  const elbow = a.elbow && b.elbow ? lerp3(a.elbow, b.elbow, t) : b.elbow ?? a.elbow
  return {
    position: lerp3(a.position, b.position, t), rotation: quatMix(a.rotation, b.rotation, t), fingers: mixBends(a.fingers, b.fingers, t), ...(elbow ? { elbow } : {}),
  }
}

/** A hand as it looks from somewhere, and back. */
export const placedAt = (eyes: Vec3, camera: Quat, hand: HandPose): HandPose =>
  turned(camera, { ...hand, position: add(eyes, rotate(camera, hand.position)) })
export const seenFrom = (eyes: Vec3, camera: Quat, hand: HandPose): HandPose => {
  const back = quatInverse(camera)
  return turned(back, { ...hand, position: rotate(back, sub(hand.position, eyes)) })
}
const turned = (turn: Quat, hand: HandPose): HandPose =>
  ({ ...hand, rotation: quatMultiply(turn, hand.rotation), ...(hand.elbow ? { elbow: rotate(turn, hand.elbow) } : {}) })

/** Directions of the bones of the thumb, seen from the right wrist: spread away from the fingers and bent back a little, and closed over them. */
const THUMB = {
  open: [normalize(vec3(0.3, -0.5, -0.81)), normalize(vec3(0.34, -0.62, -0.71)), normalize(vec3(0.36, -0.7, -0.62))],
  loose: HAND[0]!.direction,
  closed: [normalize(vec3(-0.55, -0.7, -0.45)), normalize(vec3(-0.62, -0.72, 0.3)), normalize(vec3(-0.35, -0.55, 0.75))],
} as const
/** The thumb as the shape of the hand has it: this far on the way from spread to closed. */
const LOOSE_AT = 0.3
const thumbDirection = (joint: number, bend: number): Vec3 => {
  const t = clamp01(bend)
  return normalize(t < LOOSE_AT ? lerp3(THUMB.open[joint]!, THUMB.loose, t / LOOSE_AT) : lerp3(THUMB.loose, THUMB.closed[joint]!, (t - LOOSE_AT) / (1 - LOOSE_AT)))
}

/** The left hand is the mirror image of the right one. */
const mirrorFor = (side: Side) => (v: Vec3): Vec3 => (side === 'right' ? v : vec3(-v.x, v.y, v.z))

/** Joints of one finger seen from its wrist, for given bends: where each bone begins, and how it is turned. */
export const fingerJoints = (side: Side, n: number, bends: Triple): readonly BonePose[] => {
  const shape = HAND[n]!
  const mirror = mirrorFor(side)
  const straight = mirror(shape.direction)
  const axis = normalize(cross(straight, mirror(vec3(-1, 0, 0))))
  // Closed fingers lie side by side.
  const together = quatBetween(straight, normalize(vec3(0, straight.y, straight.z * 0.25)))
  let at = mirror(shape.base)
  let turn: Quat = { x: 0, y: 0, z: 0, w: 1 }
  return Array.from({ length: PHALANGES }, (_, joint): BonePose => {
    if (n === 0) turn = quatBetween(straight, mirror(thumbDirection(joint, bends[joint]!)))
    else turn = quatMultiply(joint === 0 ? together : turn, quatFromAxis(axis, bends[joint]!))
    const pose = { position: at, rotation: turn }
    at = add(at, rotate(turn, scale(straight, shape.lengths[joint]!)))
    return pose
  })
}

/** Place of the end of a bone that begins at `joint`. */
export const boneEnd = (side: Side, n: number, joint: number, { position, rotation }: BonePose): Vec3 =>
  add(position, rotate(rotation, scale(mirrorFor(side)(HAND[n]!.direction), HAND[n]!.lengths[joint]!)))

export const fingersOf = (side: Side, hand: HandPose): readonly (readonly [Bone, BonePose])[] => hand.fingers.flatMap((bends, n) =>
  fingerJoints(side, n, bends).map(({ position, rotation }, joint): readonly [Bone, BonePose] =>
    [fingerBone(side, n, joint), { position: add(hand.position, rotate(hand.rotation, position)), rotation: quatMultiply(hand.rotation, rotation) }]))
