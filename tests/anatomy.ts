import { add, clamp, cross, distance, dot, length, lerp3, normalize, quatBetween, quatInverse, quatMultiply, rotate, scale, sub, vec3, type Quat, type Vec3 } from '../src/core/math'
import { BODY, boneAlong, FINGERS, fingerBone, FOREARM, PHALANGES, signOf, SIDES, square, type Bone, type BonePose, type FigurePose, type Side } from '../src/player/skeleton'
import { straightHand, wristOf } from '../src/player/wrist'

const [AHEAD, RIGHT, UP, DOWN] = [vec3(0, 0, -1), vec3(1, 0, 0), vec3(0, 1, 0), vec3(0, -1, 0)]
/** A knee or an elbow that is bent less than this points nowhere in particular, radians. */
const STRAIGHT = 0.12

/**
 * The joints of a body, measured as a doctor does it: angles in radians, all 0 for somebody who stands upright with hanging arms, and for
 * the shoulder the distance from where it belongs, metres. Of what there is twice this is the side that is further from that.
 */
export interface Joints {
  /** The thigh against the back: ahead (+), up to where it lies along the chest, or behind (-), and away from the other one. */
  readonly hipAhead: number
  readonly hipAside: number
  /** The knee turns outward (+) or inward (-) in the hip. */
  readonly hipTurned: number
  readonly knee: number
  /** The knee cap is turned away from where the knee bends. */
  readonly kneeAskew: number
  /** Toes toward the shin (+) or away from it (-), the sole turned to one side, and the foot turned outward against the knee. */
  readonly ankle: number
  readonly ankleAside: number
  readonly footTurned: number
  readonly toes: number
  /** The chest against the hips: around the back, and bent. */
  readonly backTurned: number
  readonly backBent: number
  /** The head against the chest: to the left, up (+) or down (-), and tilted. */
  readonly neckTurned: number
  readonly neckBent: number
  readonly neckTilted: number
  /** The upper arm: up from hanging, behind the back, across the chest, and turned outward (+) or inward (-). */
  readonly armRaised: number
  readonly armBehind: number
  readonly armAcross: number
  readonly armTurned: number
  readonly shoulderOff: number
  readonly elbow: number
  readonly palmTurned: number
  readonly palmBent: number
  readonly palmAside: number
  /** Between the end of the forearm and the hand. */
  readonly wristOff: number
  /** The furthest bent joint of a finger, toward the palm and away from it. */
  readonly fingers: number
  readonly fingersBack: number
}
export type Joint = keyof Joints

/**
 * How far healthy adults can bend and turn all this, with a little more for boots and clothes, and for what several joints of a body do
 * together and one does here: a back that bends brings the thigh to the chest. See the tables in docs/design/joints.md. Radians, and metres.
 */
export const LIMITS: Readonly<Record<Joint, readonly [least: number, most: number]>> = {
  hipAhead: [-0.7, 3.4], hipAside: [-0.55, 0.9], hipTurned: [-1.15, 1.15], knee: [0, 2.75], kneeAskew: [0, 0.35], ankle: [-1.05, 0.8], ankleAside: [-0.65, 0.65], footTurned: [-0.8, 0.8], toes: [0, 1.2],
  backTurned: [-1.2, 1.2], backBent: [0, 1.2], neckTurned: [-1.5, 1.5], neckBent: [-1.1, 1.15], neckTilted: [-0.7, 0.7],
  armRaised: [0, 3.1], armBehind: [-1.6, 1.1], armAcross: [-1.6, 0.9], armTurned: [-1.9, 1.6], shoulderOff: [0, 0.12], elbow: [0, 2.65],
  palmTurned: [-1.75, 1.75], palmBent: [-1.35, 1.3], palmAside: [-0.6, 0.8], wristOff: [0, 0.005], fingers: [0, 2], fingersBack: [-2, 0.4],
}
/** By how much a joint is bent further than people can, 0 for all that they can do. */
export const beyondLimits = (joints: Joints): readonly (readonly [Joint, number])[] =>
  (Object.entries(LIMITS) as readonly [Joint, readonly [number, number]][]).map(([joint, [least, most]]) => [joint, Math.max(0, least - joints[joint], joints[joint] - most)] as const)

const angleBetween = (a: Vec3, b: Vec3): number => Math.atan2(length(cross(a, b)), dot(a, b))
const seenFrom = ({ rotation }: Pick<BonePose, 'rotation'>, direction: Vec3): Vec3 => rotate(quatInverse(rotation), direction)
const against = (bone: BonePose, other: BonePose): Quat => quatMultiply(quatInverse(bone.rotation), other.rotation)
/** Around this line, from one direction to another: positive from the front to the right for a line that points down. */
const around = (line: Vec3, from: Vec3, to: Vec3): number => {
  const front = square(from, line)
  return Math.atan2(dot(to, cross(line, front)), dot(to, front))
}
/** How far something that hung down is turned around itself after it was swung to where it points now: outward (+). */
const turnedAround = (side: Side, pointing: Vec3, front: Vec3): number =>
  signOf(side) * around(pointing, rotate(quatBetween(DOWN, pointing), AHEAD), front)

/** The part of a turn that goes around the length of a bone, to the left, however far that is bent as well. */
const twistOf = ({ y, w }: Quat): number => 2 * Math.atan2(w < 0 ? -y : y, Math.abs(w))
/** The same for a thigh, however far it is lifted: seen from where it would point if it were only lifted ahead. */
const thighTurned = (side: Side, pointing: Vec3, front: Vec3): number => signOf(side) * around(pointing, cross(RIGHT, pointing), front)

/** Where a joint between two bones points: away from the line between their ends. Null for a straight limb. */
const pointsTo = (from: Vec3, joint: Vec3, to: Vec3): Vec3 | null =>
  angleBetween(sub(joint, from), sub(to, joint)) < STRAIGHT ? null : square(sub(joint, from), normalize(sub(to, from)))

type LegJoints = Pick<Joints, 'hipAhead' | 'hipAside' | 'hipTurned' | 'knee' | 'kneeAskew' | 'ankle' | 'ankleAside' | 'footTurned' | 'toes'>
const legJoints = (pose: FigurePose, side: Side): LegJoints => {
  const [pelvis, thigh, shin, foot, toes] = [pose.get('pelvis')!, ...(['thigh', 'shin', 'foot', 'toes'] as const).map((bone) => pose.get(`${side}:${bone}`)!)] as [BonePose, BonePose, BonePose, BonePose, BonePose]
  const [upper, lower] = [normalize(sub(shin.position, thigh.position)), normalize(sub(foot.position, shin.position))]
  const [seen, cap] = [seenFrom(pelvis, upper), rotate(thigh.rotation, AHEAD)]
  const points = pointsTo(thigh.position, shin.position, foot.position)
  const up = seenFrom(foot, scale(lower, -1))
  // A thigh that lies along the chest is ahead of the back, not behind it.
  const ahead = Math.atan2(-seen.z, -seen.y)
  return {
    hipAhead: ahead < -Math.PI / 2 ? ahead + 2 * Math.PI : ahead, hipAside: Math.asin(clamp(signOf(side) * seen.x, -1, 1)), hipTurned: thighTurned(side, seen, seenFrom(pelvis, points ?? cap)),
    knee: angleBetween(upper, lower), kneeAskew: points ? Math.abs(around(upper, points, cap)) : 0,
    ankle: Math.atan2(-up.z, up.y), ankleAside: Math.asin(clamp(up.x, -1, 1)), footTurned: points ? -signOf(side) * twistOf(against(boneAlong(shin.position, lower, points), foot)) : 0,
    toes: angleBetween(rotate(foot.rotation, AHEAD), rotate(toes.rotation, AHEAD)),
  }
}

type ArmJoints = Pick<Joints, 'armRaised' | 'armBehind' | 'armAcross' | 'armTurned' | 'shoulderOff' | 'elbow' | 'palmTurned' | 'palmBent' | 'palmAside' | 'wristOff' | 'fingers' | 'fingersBack'>
const armJoints = (pose: FigurePose, side: Side): ArmJoints => {
  const [chest, upperArm, foreArm, hand] = [pose.get('chest')!, ...(['upperArm', 'foreArm', 'hand'] as const).map((bone) => pose.get(`${side}:${bone}`)!)] as [BonePose, BonePose, BonePose, BonePose]
  const [shoulder, elbow, wrist] = [upperArm.position, foreArm.position, hand.position]
  const [upper, lower] = [normalize(sub(elbow, shoulder)), rotate(foreArm.rotation, DOWN)]
  const seen = seenFrom(chest, upper)
  const socket = add(chest.position, rotate(chest.rotation, vec3(signOf(side) * BODY.shoulder.x, BODY.shoulder.y - BODY.waist, 0)))
  const { turn, flex, aside } = wristOf(side, straightHand({ side, shoulder, pole: sub(elbow, lerp3(shoulder, wrist, 0.5)) }, wrist), hand.rotation)
  const bends = Array.from({ length: FINGERS * PHALANGES }, (_, i) => fingerBend(pose, side, Math.floor(i / PHALANGES), i % PHALANGES))
  const isBent = angleBetween(upper, lower) > STRAIGHT
  return {
    armRaised: angleBetween(DOWN, seen), armBehind: Math.asin(clamp(seen.z, -1, 1)), armAcross: Math.asin(clamp(-signOf(side) * seen.x, -1, 1)),
    armTurned: isBent ? turnedAround(side, seen, seenFrom(chest, lower)) : 0, shoulderOff: distance(shoulder, socket), elbow: angleBetween(upper, lower),
    palmTurned: turn, palmBent: flex, palmAside: aside, wristOff: distance(add(elbow, scale(lower, FOREARM)), wrist),
    fingers: Math.max(...bends), fingersBack: Math.max(...bends.map((bend) => -bend)),
  }
}
/** How far a joint of a finger is bent against the bone before it. The thumb bends another way: here it counts only how far. */
const fingerBend = (pose: FigurePose, side: Side, finger: number, joint: number): number => {
  const before = pose.get(joint === 0 ? `${side}:hand` : fingerBone(side, finger, joint - 1))!
  const turn = against(before, pose.get(fingerBone(side, finger, joint))!)
  const angle = 2 * Math.atan2(Math.hypot(turn.x, turn.y, turn.z), Math.abs(turn.w))
  // A finger that closes turns toward the palm, which looks to the middle of the body.
  const closes = finger === 0 ? 1 : Math.sign(turn.z * turn.w * -signOf(side)) || 1
  return angle * closes
}

type TrunkJoints = Pick<Joints, 'backTurned' | 'backBent' | 'neckTurned' | 'neckBent' | 'neckTilted'>
const trunkJoints = (pose: FigurePose): TrunkJoints => {
  const [pelvis, chest, head] = [pose.get('pelvis')!, pose.get('chest')!, pose.get('head')!]
  const [back, neck] = [against(pelvis, chest), against(chest, head)]
  const [looks, ear] = [rotate(neck, AHEAD), rotate(neck, RIGHT)]
  const [turned, bent] = [Math.atan2(-looks.x, -looks.z), Math.asin(clamp(looks.y, -1, 1))]
  // A head that is bent back by more than a right angle has not turned round to look behind.
  const isOver = rotate(neck, UP).y < 0
  return {
    backTurned: twistOf(back), backBent: angleBetween(UP, rotate(back, UP)),
    neckTurned: isOver ? turned - Math.sign(turned) * Math.PI : turned, neckBent: isOver ? Math.sign(bent) * Math.PI - bent : bent, neckTilted: Math.asin(clamp(ear.y, -1, 1)),
  }
}

/** The joints of one side, and those of the trunk. */
export const jointsOf = (pose: FigurePose, side: Side): Joints => ({ ...trunkJoints(pose), ...legJoints(pose, side), ...armJoints(pose, side) })

/** Part of the body that is as good as round: from one end to the other, metres. */
interface Limb { readonly name: string; readonly from: Vec3; readonly to: Vec3; readonly radius: number }
/** Thickness of what is below the clothes, metres: half of it from one side to the other. Clothes give way. */
const FLESH = { thigh: 0.062, knee: 0.05, shin: 0.042, boot: 0.036, arm: 0.038, foreArm: 0.033, hand: 0.03, finger: 0.012, chest: 0.1, belly: 0.095, head: 0.085 } as const
const on = ({ position, rotation }: BonePose, at: Vec3): Vec3 => add(position, rotate(rotation, at))
const limbsOf = (pose: FigurePose): Readonly<Record<string, Limb>> => {
  const at = (bone: Bone): BonePose => pose.get(bone)!
  const limb = (name: string, from: Vec3, to: Vec3, radius: number): readonly [string, Limb] => [name, { name, from, to, radius }]
  const sided = SIDES.flatMap((side) => {
    const [thigh, shin, foot, upperArm, foreArm, hand] = (['thigh', 'shin', 'foot', 'upperArm', 'foreArm', 'hand'] as const).map((bone) => at(`${side}:${bone}`)) as [BonePose, BonePose, BonePose, BonePose, BonePose, BonePose]
    return [
      // Both thighs begin in the same trousers: what counts is further down.
      limb(`${side} thigh`, lerp3(thigh.position, shin.position, 0.35), shin.position, FLESH.thigh), limb(`${side} shin`, shin.position, foot.position, FLESH.shin),
      limb(`${side} boot`, on(foot, vec3(0, -0.06, 0.03)), on(foot, vec3(0, -0.06, -0.14)), FLESH.boot),
      limb(`${side} arm`, lerp3(upperArm.position, foreArm.position, 0.4), foreArm.position, FLESH.arm), limb(`${side} forearm`, foreArm.position, hand.position, FLESH.foreArm),
      limb(`${side} hand`, on(hand, vec3(0, -0.03, 0)), on(hand, vec3(0, -0.1, 0)), FLESH.hand), limb(`${side} fingers`, at(fingerBone(side, 2, 0)).position, at(fingerBone(side, 2, 2)).position, FLESH.finger),
    ]
  })
  const [pelvis, chest, head] = [at('pelvis'), at('chest'), at('head')]
  return Object.fromEntries([
    ...sided, limb('belly', on(pelvis, vec3(0, 0.02, 0)), chest.position, FLESH.belly), limb('chest', on(chest, vec3(0, 0.05, 0)), on(chest, vec3(0, 0.22, 0)), FLESH.chest),
    limb('head', on(head, vec3(0, 0.03, -0.01)), on(head, vec3(0, 0.12, -0.01)), FLESH.head),
  ])
}
/** Shortest way between two lines from end to end, metres. */
const apart = (one: Limb, other: Limb): number => {
  const [a, b, between] = [sub(one.to, one.from), sub(other.to, other.from), sub(one.from, other.from)]
  const [aa, bb, ab, am, bm] = [dot(a, a), dot(b, b), dot(a, b), dot(a, between), dot(b, between)]
  const sin = aa * bb - ab * ab
  const s = sin > 1e-9 ? clamp((ab * bm - bb * am) / sin, 0, 1) : 0
  const t = clamp((ab * s + bm) / bb, 0, 1)
  const s2 = clamp((ab * t - am) / aa, 0, 1)
  return distance(add(one.from, scale(a, s2)), add(other.from, scale(b, t)))
}
/** What could get into each other. A hand may lie on whatever it likes, and nothing is ever told of neighbours. */
const PAIRS: readonly (readonly [string, string])[] = [
  ['left thigh', 'right thigh'], ['left shin', 'right shin'], ['left boot', 'right boot'], ['left shin', 'right boot'], ['left boot', 'right shin'], ['left thigh', 'right shin'], ['left shin', 'right thigh'],
  ...SIDES.flatMap((side): (readonly [string, string])[] => {
    const other = side === 'left' ? 'right' : 'left'
    return [
      [`${side} thigh`, 'chest'], [`${side} shin`, 'chest'], [`${side} thigh`, 'head'], [`${side} shin`, 'belly'],
      [`${side} arm`, 'chest'], [`${side} arm`, 'belly'], [`${side} forearm`, 'chest'], [`${side} forearm`, 'belly'], [`${side} forearm`, 'head'], [`${side} arm`, 'head'], [`${side} hand`, 'head'], [`${side} hand`, 'chest'], [`${side} hand`, 'belly'],
      [`${side} forearm`, `${side} thigh`], [`${side} forearm`, `${other} thigh`], [`${side} hand`, `${side} thigh`], [`${side} hand`, `${other} thigh`], [`${side} arm`, `${side} thigh`], [`${side} forearm`, `${side} shin`], [`${side} forearm`, `${other} shin`],
    ]
  }),
  ['left forearm', 'right forearm'], ['left arm', 'right arm'], ['left hand', 'right forearm'], ['left forearm', 'right hand'],
  ['left hand', 'right hand'], ['left fingers', 'right fingers'], ['left hand', 'right fingers'], ['left fingers', 'right hand'],
]
/** How deep parts of the body are in each other, metres, the deepest first. */
export const insideEachOther = (pose: FigurePose): readonly { readonly pair: string; readonly depth: number }[] => {
  const limbs = limbsOf(pose)
  return PAIRS.map(([one, other]) => ({ pair: `${one}, ${other}`, depth: limbs[one]!.radius + limbs[other]!.radius - apart(limbs[one]!, limbs[other]!) }))
    .filter(({ depth }) => depth > 0).sort((a, b) => b.depth - a.depth)
}

/** Share of the weight of a body that each part has, and where along it that is: the usual tables of biomechanics. */
const WEIGHTS = { head: 0.08, trunk: 0.5, upperArm: 0.027, foreArm: 0.016, hand: 0.006, thigh: 0.1, shin: 0.0465, foot: 0.0145 } as const
/** Where the weight of the whole body is, without what it carries. */
export const weightOf = (pose: FigurePose): Vec3 => {
  const at = (bone: Bone): Vec3 => pose.get(bone)!.position
  const parts: readonly (readonly [number, Vec3])[] = [
    [WEIGHTS.head, on(pose.get('head')!, vec3(0, 0.08, -0.02))], [WEIGHTS.trunk, lerp3(at('pelvis'), add(at('chest'), rotate(pose.get('chest')!.rotation, vec3(0, BODY.neck - BODY.waist, 0))), 0.5)],
    ...SIDES.flatMap((side): (readonly [number, Vec3])[] => [
      [WEIGHTS.upperArm, lerp3(at(`${side}:upperArm`), at(`${side}:foreArm`), 0.44)], [WEIGHTS.foreArm, lerp3(at(`${side}:foreArm`), at(`${side}:hand`), 0.43)], [WEIGHTS.hand, at(`${side}:hand`)],
      [WEIGHTS.thigh, lerp3(at(`${side}:thigh`), at(`${side}:shin`), 0.43)], [WEIGHTS.shin, lerp3(at(`${side}:shin`), at(`${side}:foot`), 0.43)], [WEIGHTS.foot, on(pose.get(`${side}:foot`)!, vec3(0, -0.05, -0.05))],
    ]),
  ]
  const whole = parts.reduce((sum, [weight]) => sum + weight, 0)
  return scale(parts.reduce((sum, [weight, place]) => add(sum, scale(place, weight)), vec3(0, 0, 0)), 1 / whole)
}
