import { add, clamp01, cross, dot, length, lerp, lerp3, normalize, quatBetween, quatFromAxis, quatFromYaw, quatInverse, quatMix, quatMultiply, rotate, scale, smoothstep, sub, vec3, type Quat, type Vec3 } from '../core/math'
import type { Item } from '../physics/physicsWorld'
import { lumpOf } from '../world/shapes'
import { leadingEnd, type Taken } from './grasp'
import { ASKEW, type Grips } from './grips'
import type { View } from './hands'
import { aheadOf } from './head'
import { bend, FOREARM, signOf, SIDES, UPPER_ARM, type BonePose, type Side } from './skeleton'
import { levelEyes, shouldersOf, yawOf } from './stoop'
import { comfortable, handFrom, straightHand, wristOf, type Arm, type Wrist } from './wrist'

/** How a thing is held. */
export interface Hold {
  /** Its place seen from the eyes, metres. */
  readonly right: number
  readonly up: number
  readonly ahead: number
  /** The furthest from the shoulder that the arm brings it, and that the wrist is: little for bent elbows, more for straight ones, metres. */
  readonly arm: number
  readonly wrists: number
  /** The closest to the spine, or the thing would be inside the jacket, metres. */
  readonly clear: number
  /** Where the elbow points: x away from the body, y up, z back. */
  readonly elbow: Vec3
  /** What the wrist does, and how much of that the thing takes part in: at 0 it stays turned the way it lay, as far as wrists allow it. */
  readonly wrist: Wrist
  readonly led: number
  /** How much its place belongs to the shoulders instead of the eyes, which go down and ahead when somebody looks at their feet: 0..1. */
  readonly atShoulder: number
}
/** What the hands can do with a thing: carry it, draw it back, bring it down on something, and let it fly. */
export type Holding = 'carried' | 'drawn' | 'struck' | 'thrown'

/** Heavy stones are carried in front of the body with both hands, kilograms. */
const MIDDLE = { from: 4, to: 8 } as const
/** Beside the body nothing is in the way. */
const BESIDE = -1
/** An arm that is stretched as far as it goes, metres. */
const STRAIGHT = UPPER_ARM + FOREARM
/** The elbow of an arm that only carries something: down, outward and back. */
export const HANGING_ELBOW = vec3(0.42, -1, 0.3)
/** Values for a thing without thickness. For a real one its size times `THICKNESS` is added. */
const ONE_HAND: Readonly<Record<Holding, Hold>> = {
  carried: { right: 0.2, up: -0.19, ahead: 0.42, arm: 0.53, wrists: 0.49, clear: 0.12, elbow: HANGING_ELBOW, wrist: { turn: 0.5, flex: -0.3, aside: 0 }, led: 0, atShoulder: 0 },
  // The elbow is lifted to the side, the forearm stands, and the palm looks ahead and up.
  drawn: { right: 0.34, up: 0.04, ahead: 0.06, arm: 0.5, wrists: STRAIGHT, clear: BESIDE, elbow: vec3(0.85, -0.4, -0.3), wrist: { turn: 0.2, flex: -0.6, aside: 0 }, led: 1, atShoulder: 1 },
  struck: { right: 0.1, up: -0.24, ahead: 0.5, arm: 0.56, wrists: STRAIGHT, clear: 0.12, elbow: vec3(0.6, -0.8, 0), wrist: { turn: -0.8, flex: -0.1, aside: 0.2 }, led: 1, atShoulder: 0 },
  // Above the shoulder, the arm nearly straight and the palm behind the stone.
  thrown: { right: 0.2, up: 0.12, ahead: 0.57, arm: 0.68, wrists: STRAIGHT, clear: 0.12, elbow: vec3(0.9, -0.4, 0), wrist: { turn: -0.1, flex: -0.45, aside: 0 }, led: 1, atShoulder: 0 },
}
const TWO_HANDS: Readonly<Record<Holding, Hold>> = {
  carried: { right: 0.01, up: -0.17, ahead: 0.34, arm: 0.48, wrists: 0.46, clear: 0.15, elbow: HANGING_ELBOW, wrist: { turn: 0.5, flex: -0.5, aside: 0 }, led: 0, atShoulder: 0 },
  drawn: { right: 0.01, up: -0.27, ahead: 0.14, arm: 0.36, wrists: 0.46, clear: 0.15, elbow: vec3(0.35, -0.8, 0.7), wrist: { turn: 0.5, flex: -0.6, aside: 0 }, led: 0, atShoulder: 0 },
  struck: { right: 0.01, up: -0.33, ahead: 0.36, arm: 0.48, wrists: 0.52, clear: 0.15, elbow: HANGING_ELBOW, wrist: { turn: 0.3, flex: -0.3, aside: 0 }, led: 0, atShoulder: 0 },
  thrown: { right: 0.01, up: -0.1, ahead: 0.47, arm: 0.6, wrists: STRAIGHT, clear: 0.15, elbow: vec3(0.4, -1, 0.1), wrist: { turn: 0.3, flex: -0.6, aside: 0 }, led: 0, atShoulder: 0 },
}
const THICKNESS = { up: -0.4, ahead: 0.75, arm: 0.5, clear: 0.95 } as const
/**
 * A stick is held behind its middle. It points up and ahead like a torch, and back over the shoulder when it is drawn. In a throw the
 * palm faces the head: with a palm that looks ahead the stick would swing through it.
 */
const STICK: Readonly<Record<Holding, Hold>> = {
  carried: { right: 0.22, up: -0.25, ahead: 0.45, arm: 0.52, wrists: 0.5, clear: 0.15, elbow: HANGING_ELBOW, wrist: { turn: -0.5, flex: 0, aside: 0.45 }, led: 1, atShoulder: 0 },
  drawn: { right: 0.33, up: 0.1, ahead: 0.06, arm: 0.5, wrists: STRAIGHT, clear: BESIDE, elbow: vec3(0.5, -0.35, -0.7), wrist: { turn: 0.6, flex: 0, aside: -0.12 }, led: 1, atShoulder: 1 },
  struck: { right: 0.12, up: -0.26, ahead: 0.56, arm: 0.58, wrists: STRAIGHT, clear: 0.15, elbow: vec3(0.5, -0.9, 0.1), wrist: { turn: -0.15, flex: 0, aside: 0.5 }, led: 1, atShoulder: 0 },
  thrown: { right: 0.18, up: 0.12, ahead: 0.6, arm: 0.68, wrists: STRAIGHT, clear: 0.15, elbow: vec3(0.6, -0.8, 0), wrist: { turn: 0.6, flex: 0, aside: 0.25 }, led: 1, atShoulder: 0 },
}
const HALF_TURN = quatFromAxis(vec3(0, 1, 0), Math.PI)
/** Things are taken the way they are carried by somebody who looks ahead and a little down, radians. */
const USUAL_PITCH = -0.15
const USUAL: View = { eye: vec3(0, 0, 0), direction: vec3(0, Math.sin(USUAL_PITCH), -Math.cos(USUAL_PITCH)) }
const NOT_TURNED: Quat = { x: 0, y: 0, z: 0, w: 1 }
/** The backpack, seen from the middle between the shoulders: beside the back, below the right shoulder. */
const PACK = vec3(0.3, -0.28, 0.24)

/** Half the thickness of a stick with a hand around it, metres. */
const IN_FIST = 0.03
const sizeOf = ({ shape, scale: size }: Item): number => {
  const lump = lumpOf(shape)
  return lump ? lump.radii.x * size : IN_FIST
}

const mixWrists = (a: Wrist, b: Wrist, t: number): Wrist => ({ turn: lerp(a.turn, b.turn, t), flex: lerp(a.flex, b.flex, t), aside: lerp(a.aside, b.aside, t) })
export const mixHolds = (a: Hold, b: Hold, t: number): Hold => (t <= 0 ? a : t >= 1 ? b : {
  right: lerp(a.right, b.right, t), up: lerp(a.up, b.up, t), ahead: lerp(a.ahead, b.ahead, t), arm: lerp(a.arm, b.arm, t), wrists: lerp(a.wrists, b.wrists, t), clear: lerp(a.clear, b.clear, t),
  elbow: lerp3(a.elbow, b.elbow, t), wrist: mixWrists(a.wrist, b.wrist, t), led: lerp(a.led, b.led, t), atShoulder: lerp(a.atShoulder, b.atShoulder, t),
})

export const holdOf = (item: Item, how: Holding): Hold => {
  if (!lumpOf(item.shape)) return STICK[how]
  const hold = mixHolds(ONE_HAND[how], TWO_HANDS[how], smoothstep(MIDDLE.from, MIDDLE.to, item.mass))
  const size = sizeOf(item)
  return {
    ...hold, up: hold.up + THICKNESS.up * size, ahead: hold.ahead + THICKNESS.ahead * size, arm: hold.arm + THICKNESS.arm * size, clear: hold.clear + THICKNESS.clear * size,
  }
}

const rightOfView = ({ direction }: View): Vec3 => normalize(cross(direction, vec3(0, 1, 0)))

/** Along the view, not straight ahead: the upper part of the picture is for the forest, so a thing hangs below it. */
const seenFrom = (view: View, { right, up, ahead, atShoulder }: Hold): Vec3 =>
  add(lerp3(view.eye, levelEyes(view), atShoulder), add(scale(lerp3(view.direction, aheadOf(yawOf(view)), atShoulder), ahead), add(scale(rightOfView(view), right), vec3(0, up, 0))))

/** Also an arm that hangs down stays bent: it reaches less far there. */
const HANGING = 0.88
/** An arm is only so long, and there is a body behind the thing: seen from the shoulders, x to the right, y up, -z ahead. */
const withinArms = (way: Vec3, { arm, clear }: Hold): Vec3 => {
  const far = Math.max(length(way), 1e-6)
  const most = arm * lerp(1, HANGING, clamp01(-way.y / far))
  const near = scale(way, Math.min(1, most / far))
  const ahead = Math.max(clear, -near.z)
  // What cannot be closer to the body has to be higher.
  const below = Math.sqrt(Math.max(0, most * most - ahead * ahead - near.x * near.x))
  return vec3(near.x, Math.max(near.y, -below), -ahead)
}

/** Where a thing is in the world when it is held like this. `turn` comes from `turnFor`. */
export const placeOf = (item: Item, view: View, hold: Hold, turn: Quat): BonePose => {
  const yaw = quatFromYaw(yawOf(view))
  const { right, middle } = shouldersOf(view)
  const shoulder = lerp3(right, middle, lumpOf(item.shape) ? smoothstep(MIDDLE.from, MIDDLE.to, item.mass) : 0)
  const way = withinArms(rotate(quatInverse(yaw), sub(seenFrom(view, hold), shoulder)), hold)
  return { position: add(shoulder, rotate(yaw, way)), rotation: quatMultiply(yaw, turn) }
}

/** Direction of an elbow in the world. */
export const elbowOf = (side: Side, { x, y, z }: Vec3, yaw: number): Vec3 => rotate(quatFromYaw(yaw), vec3(x * signOf(side), y, z))

/** A palm that carries something lies beside it and below it, in sizes of the thing, and the wrist is a little closer to the body, metres. */
const PALM_BELOW = { beside: 0.8, below: 0.45, wrist: vec3(0, -0.03, 0.07) } as const
/** Directions of both forearms that carry a thing, seen by a player who looks ahead. */
const forearmsFor = (item: Item): Readonly<Record<Side, Vec3>> => {
  const hold = holdOf(item, 'carried')
  const [shoulders, { position }] = [shouldersOf(USUAL), placeOf(item, USUAL, hold, NOT_TURNED)]
  const along = (side: Side): Vec3 => {
    const wrist = add(scale(vec3(PALM_BELOW.beside * signOf(side), -PALM_BELOW.below, 0), sizeOf(item)), PALM_BELOW.wrist)
    const { x, y, z } = sub(add(position, wrist), shoulders[side])
    const bent = vec3(x, y, Math.max(z, -Math.sqrt(Math.max(0, hold.wrists ** 2 - x * x - y * y))))
    const { joint, end } = bend(shoulders[side], add(shoulders[side], bent), UPPER_ARM, FOREARM, elbowOf(side, hold.elbow, 0))
    return normalize(sub(end, joint))
  }
  return { left: along('left'), right: along('right') }
}

/** The leading end of a stick in a hand that carries it, and the side of the stick where the palm is. Worked out from the arm. */
const stickInHand = (side: Side): { readonly ahead: Vec3; readonly palm: Vec3 } => {
  const { right, up, ahead, elbow, wrist } = STICK.carried
  const place = add(scale(USUAL.direction, ahead), vec3(right * signOf(side), up, 0))
  const hand = handFrom(side, straightHand({ side, shoulder: shouldersOf(USUAL)[side], pole: elbowOf(side, elbow, 0) }, place), wrist)
  return { ahead: rotate(hand, normalize(vec3(0, -ASKEW, -1))), palm: rotate(hand, vec3(-signOf(side), 0, 0)) }
}
const STICK_IN_HAND = { left: stickInHand('left'), right: stickInHand('right') } as const

/** What hands have to know when they take a thing: the way it will be carried. Then the wrists stay straight. */
export const carriedBy = (item: Item, hands: readonly Side[]): Pick<Taken, 'forearms' | 'palm'> =>
  ({ forearms: forearmsFor(item), palm: STICK_IN_HAND[hands[0] ?? 'right'].palm })

/** How a thing is held, as seen by the player: the side that lay on top stays on top, with its snow and moss. */
export const turnFor = (item: Item, view: View, lain: Quat = item.body.rotation(), side: Side = 'right'): Quat => {
  const seen = quatMultiply(quatInverse(quatFromYaw(yawOf(view))), lain)
  if (lumpOf(item.shape)) return seen
  // Whichever end is ahead stays ahead. A stick can only be rolled about its length.
  const along = quatBetween(vec3(1, 0, 0), STICK_IN_HAND[side].ahead)
  const grip = leadingEnd(seen, side) > 0 ? along : quatMultiply(along, HALF_TURN)
  const top = rotate(quatInverse(lain), vec3(0, 1, 0))
  const wanted = rotate(quatInverse(grip), vec3(0, 1, 0))
  return quatMultiply(grip, quatFromAxis(vec3(1, 0, 0), Math.atan2(wanted.z, wanted.y) - Math.atan2(top.z, top.y)))
}

/** Rounds until thing and wrists agree: a wrist moves when the thing in the hand is turned. */
const ROUNDS = 5
/** Wrists may do this much more than what is comfortable before a thing is tilted: the elbow, which gives way, takes the rest. */
const EFFORT = 1.2
/** A hand on a thing, seen from the thing, and the arm that it belongs to. */
interface Holder { readonly grip: BonePose; readonly arm: Arm }

/** How much closer to the body a thing has to be, so that no arm is stretched further than `wrists`, metres. */
const closerBy = (holders: readonly Holder[], at: BonePose, ahead: Vec3, wrists: number): number => Math.max(0, ...holders.map(({ grip, arm }) => {
  const way = sub(add(at.position, rotate(at.rotation, grip.position)), arm.shoulder)
  const far = dot(way, ahead)
  return far - Math.sqrt(Math.max(0, wrists * wrists - dot(way, way) + far * far))
}))

/** How a thing has to be turned so that every wrist does something `possible`. */
const turnedBy = (holders: readonly Holder[], at: BonePose, possible: (wrist: Wrist) => Wrist): Quat => {
  const [one, other] = holders.map(({ grip, arm }) => {
    const hand = quatMultiply(at.rotation, grip.rotation)
    const straight = straightHand(arm, add(at.position, rotate(at.rotation, grip.position)))
    return quatMultiply(handFrom(arm.side, straight, possible(wristOf(arm.side, straight, hand))), quatInverse(hand))
  })
  return quatMultiply(other ? quatMix(one!, other, 0.5) : one!, at.rotation)
}

/**
 * A thing in the hands turns with them: a hand is bent only as far as its wrist goes, seen from a forearm that comes from the
 * shoulder. And it is only as far away as the elbows let it be. `twist` is the turn of the shoulders to the left, radians.
 */
export const heldAt = (at: BonePose, grips: Grips, view: View, { elbow, led, wrist, wrists, clear }: Hold, twist: number): BonePose => {
  const [shoulders, yaw] = [shouldersOf(view, twist), yawOf(view)]
  const holders = SIDES.flatMap((side): Holder[] => (grips[side] ? [{ grip: grips[side], arm: { side, shoulder: shoulders[side], pole: elbowOf(side, elbow, yaw) } }] : []))
  if (!holders.length) return at
  const ahead = aheadOf(yaw)
  const room = Math.max(0, dot(sub(at.position, shoulders.middle), ahead) - clear)
  const closer = (now: BonePose): BonePose => ({ ...now, position: add(at.position, scale(ahead, -Math.min(room, closerBy(holders, { ...now, position: at.position }, ahead, wrists)))) })
  const settled = (possible: (wrist: Wrist) => Wrist): BonePose => {
    let now = closer(at)
    for (let i = 0; i < ROUNDS; i++) now = closer({ ...now, rotation: turnedBy(holders, now, possible) })
    return now
  }
  const lying = led < 1 ? settled((now) => comfortable(now, EFFORT)) : null
  const leading = led > 0 ? settled(() => wrist) : null
  if (!lying || !leading) return (lying ?? leading)!
  return { position: lerp3(lying.position, leading.position, led), rotation: quatMix(lying.rotation, leading.rotation, led) }
}

/** In the opening of the backpack, where the hand of this side reaches it. */
export const inPack = (view: View, side: Side, turn: Quat): BonePose => {
  const yaw = quatFromYaw(yawOf(view))
  return { position: add(shouldersOf(view).middle, rotate(yaw, vec3(PACK.x * signOf(side), PACK.y, PACK.z))), rotation: quatMultiply(yaw, turn) }
}
