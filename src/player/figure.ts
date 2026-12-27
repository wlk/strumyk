import {
  add, clamp, clamp01, cross, ease, length, lerp, lerp3, normalize, quatBetween, quatFromAxes, quatFromAxis, quatFromYaw, quatInverse, quatMix, quatMultiply, rotate,
  scale, smoothstep, sub, vec3, type Quat, type Vec3,
} from '../core/math'
import { Gait, turnBetween, type FootPose, type Walk } from './gait'
import { handTurn, withinReach, type Grips, type HandPose } from './grips'
import { aheadOf, eyesAt, nod, rightOf } from './head'
import {
  bend, BODY, boneAlong, fingerBone, FOREARM, HAND, PHALANGES, SHIN, signOf, SIDES, SOLE, square, THIGH, UPPER_ARM, type Bone, type BonePose, type FigurePose, type Side,
} from './skeleton'

export interface Posture extends Walk {
  /** Eyes of the player with the head held level, metres in the world. */
  readonly level: Vec3
  readonly pitch: number
  readonly grips: Grips
  /** The hands have just let go of something with force. */
  readonly thrown: boolean
  /** Free way ahead of the chest, metres. */
  readonly free: number
  readonly kick: Swing | null
}
type Floor = (x: number, z: number) => number
/**
 * A kick of the right leg: how far it is stretched, 0..1, and the place that the middle of the boot goes to. A boot that sweeps
 * through leaves gets the `floor` below them: it goes along that, and up only at the end.
 */
export interface Swing { readonly stretch: number; readonly at: Vec3; readonly floor: Floor | null }

const UP = vec3(0, 1, 0)
/** Height of the eyes of somebody who stands upright, and of somebody who crouches. */
const EYES = { upright: 1.64, crouched: 0.86 } as const
/** The top of the spine, seen from the level eyes: below and a little behind. Who looks at their feet leans back. */
const NECK = { below: 0.215, behind: 0.04, back: 0.12 } as const
const SPINE = BODY.neck - BODY.hip.y
/** How far the back bends forward: crouched, and for every m/s. */
const LEAN = { crouched: 0.62, perSpeed: 0.035 } as const
/** The whole foot from the ankle to the ball, metres. */
const BALL = 0.13
/** In a kick the boot is lifted on its way, with the toes up, and the hip follows. */
const KICK = { side: 'right', lift: 0.16, toes: -0.4, hip: 0.12 } as const
/** How late a boot that sweeps goes up. */
const RISES = 3
const LEG = (THIGH + SHIN) * 0.998
/** A shoulder gives way this far before the hand has to let go, metres. */
const SHOULDER_GIVES = 0.17
const ARM = (UPPER_ARM + FOREARM) * 0.985

/** Free hands, seen from the eyes: raised in front while looking ahead, hanging beside the body while looking down. */
const RAISED = { side: 0.225, up: -0.248, ahead: 0.41, follow: 0.85, highest: 0.45 } as const
const HANGING = { side: 0.275, up: -0.68, ahead: 0.14, from: 0.8, to: 1.3 } as const
/** Nobody holds both hands alike: the left one is a little lower, closer and further out. */
const UNEVEN: Readonly<Record<Side, { readonly side: number; readonly up: number; readonly ahead: number; readonly turn: number }>> = {
  left: { side: 0.012, up: -0.01, ahead: -0.022, turn: 0.16 }, right: { side: 0, up: 0, ahead: 0, turn: 0 },
}
const RELAXED: HandPose['curl'] = [0.36, 0.5, 0.32]
/** A relaxed hand closes more from finger to finger, the little one most. The thumb is not counted. */
const CASCADE = [0, 0.62, 0.92, 1.14, 1.32] as const
const LOOSE_THUMB = 0.08
/** Breathing lifts the shoulders, and the hands are never quite still: metres, and turns per second. */
const BREATH = { shoulders: 0.0045, hands: 0.003, rate: 0.24, sway: 0.0035, swayRate: 0.13 } as const
const SWING = 0.17
/** Closer to a trunk than this the hands are drawn back, metres. */
const ROOM = 0.62
/** Seconds to take hold of something, to let go, and to finish a throw. */
const HOLD_SECONDS = 0.13
const RELEASE_SECONDS = 0.32
const FOLLOW_THROUGH = { ahead: 0.17, up: 0.02 } as const

interface Hold { readonly weight: number; readonly thrown: boolean; /** The last grip, as seen from the camera. */ readonly last: HandPose | null }
const FREE: Hold = { weight: 0, thrown: false, last: null }

const mixHands = (a: HandPose, b: HandPose, t: number): HandPose => ({
  position: lerp3(a.position, b.position, t), rotation: quatMix(a.rotation, b.rotation, t),
  curl: [lerp(a.curl[0], b.curl[0], t), lerp(a.curl[1], b.curl[1], t), lerp(a.curl[2], b.curl[2], t)], thumb: lerp(a.thumb, b.thumb, t),
})

/** From the way the player moves to the pose of the whole body. */
export class Figure {
  private readonly gait = new Gait()
  private holds: Readonly<Record<Side, Hold>> = { left: FREE, right: FREE }
  private room = 1
  private clock = 0

  update(posture: Posture, dt: number): FigurePose {
    this.clock += dt
    this.gait.update(posture, dt)
    this.room = lerp(this.room, clamp((posture.free - 0.14) / (ROOM - 0.14), 0.3, 1), ease(10, dt))
    const crouched = clamp01((EYES.upright - (posture.level.y - posture.feet.y)) / (EYES.upright - EYES.crouched))
    const speed = Math.hypot(posture.motion.x, posture.motion.z)
    const ahead = aheadOf(posture.yaw)
    const lean = LEAN.crouched * crouched + LEAN.perSpeed * speed
    const spine = add(scale(ahead, Math.sin(lean)), scale(UP, Math.cos(lean)))
    const neck = sub(posture.level, add(scale(UP, NECK.below), scale(ahead, NECK.behind + NECK.back * nod(posture.pitch) * (1 - crouched))))
    const hip = sub(neck, scale(spine, SPINE))
    const pelvis = this.upright(hip, spine, rightOf(this.gait.yaw))
    const chest = this.upright(add(hip, scale(spine, BODY.waist - BODY.hip.y)), spine, rightOf(posture.yaw))
    return new Map<Bone, BonePose>([
      ['pelvis', pelvis], ['chest', chest],
      ...SIDES.flatMap((side) => [...this.leg(side, pelvis, side === KICK.side ? posture.kick : null, posture.yaw), ...this.arm(side, chest, posture, crouched, dt)]),
    ])
  }

  private upright(position: Vec3, spine: Vec3, right: Vec3): BonePose {
    const x = square(right, spine)
    return { position, rotation: quatFromAxes(x, spine, cross(x, spine)) }
  }

  private leg(side: Side, pelvis: BonePose, kick: Swing | null, view: number): readonly (readonly [Bone, BonePose])[] {
    const { at, yaw, tilt } = kick ? swung(this.gait.foot(side), kick, view) : this.gait.foot(side)
    const toes = aheadOf(yaw)
    const joined = add(pelvis.position, rotate(pelvis.rotation, vec3(signOf(side) * BODY.hip.x, 0, 0)))
    const way = sub(add(at, scale(UP, BODY.ankle)), joined)
    const hip = kick ? add(joined, scale(normalize(way), clamp(length(way) - LEG, 0, KICK.hip))) : joined
    const outward = scale(rightOf(this.gait.yaw), signOf(side) * 0.22)
    const { joint, end } = bend(hip, add(at, scale(UP, BODY.ankle)), THIGH, SHIN, add(aheadOf(this.gait.yaw), outward))
    // A leg that is too short for the step lifts its heel.
    const heel = kick ? 0 : Math.asin(clamp((end.y - at.y - BODY.ankle) / BALL, 0, 0.85))
    return [
      [`${side}:thigh`, boneAlong(hip, sub(joint, hip), toes)],
      [`${side}:shin`, boneAlong(joint, sub(end, joint), toes)],
      [`${side}:foot`, { position: end, rotation: quatMultiply(quatFromYaw(yaw), quatFromAxis(vec3(1, 0, 0), -Math.max(heel, tilt) - Math.min(0, tilt))) }],
    ]
  }

  private arm(side: Side, chest: BonePose, posture: Posture, crouched: number, dt: number): readonly (readonly [Bone, BonePose])[] {
    const sign = signOf(side)
    const socket = add(chest.position, rotate(chest.rotation, vec3(sign * BODY.shoulder.x, BODY.shoulder.y - BODY.waist + BREATH.shoulders * this.wave(BREATH.rate), 0)))
    const hand = withinReach(this.hand(side, posture, crouched, dt), socket, ARM + SHOULDER_GIVES)
    const way = sub(hand.position, socket)
    const shoulder = add(socket, scale(normalize(way), Math.max(0, length(way) - ARM)))
    const pole = add(scale(UP, -1), add(scale(rightOf(posture.yaw), sign * 0.38), scale(aheadOf(posture.yaw), -0.3)))
    const { joint } = bend(shoulder, hand.position, UPPER_ARM, FOREARM, pole)
    const front = aheadOf(posture.yaw)
    return [
      [`${side}:upperArm`, boneAlong(shoulder, sub(joint, shoulder), front)],
      [`${side}:foreArm`, boneAlong(joint, sub(hand.position, joint), add(front, UP))],
      [`${side}:hand`, hand],
      ...fingersOf(side, hand),
    ]
  }

  /** -1..1 */
  private wave(rate: number, phase = 0): number { return Math.sin((this.clock * rate + phase) * 2 * Math.PI) }

  /** The free hand, what it holds, or something in between. */
  private hand(side: Side, posture: Posture, crouched: number, dt: number): HandPose {
    const free = this.freeHand(side, posture, crouched)
    const grip = posture.grips[side]
    const eyes = eyesAt(posture.level, posture.yaw, posture.pitch)
    const camera = quatMultiply(quatFromYaw(posture.yaw), quatFromAxis(vec3(1, 0, 0), posture.pitch))
    const before = this.holds[side]
    if (grip) {
      const weight = Math.min(1, before.weight + dt / HOLD_SECONDS)
      this.holds = { ...this.holds, [side]: { weight, thrown: false, last: seenFrom(eyes, camera, grip) } }
      return mixHands(free, grip, smoothstep(0, 1, weight))
    }
    if (!before.last) return free
    const weight = before.weight - dt / RELEASE_SECONDS
    const thrown = before.thrown || (posture.thrown && before.weight === 1)
    this.holds = { ...this.holds, [side]: weight > 0 ? { ...before, weight, thrown } : FREE }
    if (weight <= 0) return free
    const done = 1 - weight
    const reach = thrown ? Math.sin(Math.min(1, done * 1.6) * Math.PI) : 0
    const last = { ...before.last, position: add(before.last.position, vec3(0, FOLLOW_THROUGH.up * reach, -FOLLOW_THROUGH.ahead * reach)), curl: thrown ? RELAXED : before.last.curl }
    return mixHands(free, placedAt(eyes, camera, last), smoothstep(0, 1, weight))
  }

  private freeHand(side: Side, { level, yaw, pitch, motion }: Posture, crouched: number): HandPose {
    const sign = signOf(side)
    const [ahead, right] = [aheadOf(yaw), rightOf(yaw)]
    const speed = Math.hypot(motion.x, motion.z)
    // The arm goes with the opposite leg.
    const swing = -sign * this.gait.spread * SWING * (1 + speed * 0.18)
    const own = UNEVEN[side]
    const alive = add(scale(UP, BREATH.hands * this.wave(BREATH.rate, -0.08)), scale(right, BREATH.sway * this.wave(BREATH.swayRate, sign * 0.2)))
    const tilt = Math.min(pitch, RAISED.highest) * RAISED.follow
    const view = add(scale(ahead, Math.cos(tilt)), scale(UP, Math.sin(tilt)))
    const above = cross(right, view)
    const raised: HandPose = {
      position: add(eyesAt(level, yaw, pitch), add(alive, add(scale(right, sign * (RAISED.side + own.side - Math.max(0, swing) * 0.25)), add(scale(above, RAISED.up + own.up + Math.abs(swing) * 0.15), scale(view, (RAISED.ahead + own.ahead + swing) * this.room))))),
      // The palms face each other and a little down, with loose wrists.
      ...facing(side, add(add(view, scale(above, -0.1 - own.turn)), scale(right, -sign * (0.3 + own.turn))), add(scale(right, -sign * (0.85 - own.turn)), scale(above, -0.62))),
    }
    const hanging: HandPose = {
      position: add(level, add(alive, add(scale(right, sign * (HANGING.side + own.side)), add(scale(UP, (HANGING.up + own.up) * (1 - 0.45 * crouched)), scale(ahead, HANGING.ahead + own.ahead + swing * 1.1))))),
      ...facing(side, add(add(scale(UP, -1), scale(ahead, 0.42 - own.turn)), scale(right, -sign * 0.12)), add(scale(right, -sign), scale(ahead, -0.45 - own.turn))),
    }
    return mixHands(raised, hanging, smoothstep(HANGING.from, HANGING.to, -pitch))
  }
}

/** Height of a boot that sweeps, on its way from one place to another: a bank ahead lifts it. */
const swept = (from: Vec3, to: Vec3, { x, z }: Vec3, stretch: number, floor: Floor): number => {
  const above = (at: Vec3): number => at.y - floor(at.x, at.z)
  return floor(x, z) + lerp(above(from), above(to), stretch ** RISES)
}

/** From where the foot stands to where it kicks. */
const swung = (foot: FootPose, { stretch, at, floor }: Swing, yaw: number): FootPose => {
  const ankle = sub(at, scale(aheadOf(yaw), SOLE))
  const straight = lerp3(foot.at, ankle, stretch)
  return {
    at: { ...straight, y: floor ? swept(foot.at, ankle, straight, stretch, floor) : straight.y + KICK.lift * Math.sin(stretch * Math.PI) },
    yaw: foot.yaw + turnBetween(foot.yaw, yaw) * stretch, tilt: lerp(foot.tilt, KICK.toes, stretch),
  }
}

const facing = (side: Side, fingers: Vec3, palm: Vec3): Omit<HandPose, 'position'> => {
  const along = normalize(fingers)
  return { rotation: handTurn(side, along, square(palm, along)), curl: RELAXED, thumb: LOOSE_THUMB }
}

const seenFrom = (eyes: Vec3, camera: Quat, hand: HandPose): HandPose => {
  const back = quatInverse(camera)
  return { ...hand, position: rotate(back, sub(hand.position, eyes)), rotation: quatMultiply(back, hand.rotation) }
}
const placedAt = (eyes: Vec3, camera: Quat, hand: HandPose): HandPose =>
  ({ ...hand, position: add(eyes, rotate(camera, hand.position)), rotation: quatMultiply(camera, hand.rotation) })

/** Directions of the closed thumb, seen from the right wrist: first beside the palm, then across the fingers. */
const THUMB = [normalize(vec3(-0.55, -0.7, -0.45)), normalize(vec3(-0.62, -0.72, 0.3)), normalize(vec3(-0.35, -0.55, 0.75))] as const

const fingersOf = (side: Side, hand: HandPose): readonly (readonly [Bone, BonePose])[] => HAND.flatMap((shape, n) => {
  // Whatever is held is touched by all fingers alike.
  const more = lerp(CASCADE[n]!, 1, clamp01((hand.thumb - LOOSE_THUMB) / 0.25))
  // The left hand is the mirror image of the right one.
  const mirror = (v: Vec3): Vec3 => (side === 'right' ? v : vec3(-v.x, v.y, v.z))
  const straight = mirror(shape.direction)
  const palm = mirror(vec3(-1, 0, 0))
  const axis = normalize(cross(straight, palm))
  // Closed fingers lie side by side.
  const together = quatBetween(straight, normalize(vec3(0, straight.y, straight.z * 0.25)))
  let at = mirror(shape.base)
  let turn: Quat = { x: 0, y: 0, z: 0, w: 1 }
  return Array.from({ length: PHALANGES }, (_, joint): readonly [Bone, BonePose] => {
    if (n === 0) turn = quatBetween(straight, normalize(lerp3(straight, mirror(THUMB[joint]!), hand.thumb)))
    else turn = quatMultiply(joint === 0 ? together : turn, quatFromAxis(axis, hand.curl[joint]! * more))
    const pose = { position: add(hand.position, rotate(hand.rotation, at)), rotation: quatMultiply(hand.rotation, turn) }
    at = add(at, rotate(turn, scale(straight, shape.lengths[joint]!)))
    return [fingerBone(side, n, joint), pose]
  })
})
