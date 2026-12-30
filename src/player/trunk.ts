import { add, clamp, clamp01, cross, dot, ease, length, lerp, lerp3, levelLength, normalize, quatBetween, quatFromAxes, quatFromAxis, quatMultiply, rotate, scale, smoothstep, softMin, sub, turnBetween, turnedToward, vec3, type Vec3 } from '../core/math'
import { aheadOf, nod, rightOf } from './head'
import type { Kicking } from './kickPose'
import type { Seated } from './sitting'
import { BODY, signOf, square, type BonePose, type Side } from './skeleton'
import type { Sway } from './sway'

const UP = vec3(0, 1, 0)
export const SPINE = BODY.neck - BODY.hip.y
/** The top of the spine, seen from the level eyes: below and a little behind. Who looks at their feet leans back. Metres. */
export const NECK = { below: 0.215, behind: 0.04, back: 0.05, standing: 1.425 } as const
/** Height of the eyes above the feet from which on somebody bends down, and that of somebody who crouches. */
const EYES = { upright: 1.55, crouched: 0.86 } as const
/** The lower the head, the further the back bends, up to nearly level: radians for every metre. The knees do the rest. */
const LEAN = { from: 0.06, perMetre: 1.8, most: 1.25, soft: 0.2 } as const
/**
 * The hips never get further behind the feet than this, or the body would fall over: metres. Crouched knees are far enough ahead
 * to make up for more. Whoever has the head behind the feet, as with a stone at the chest, pushes the hips forward and leans
 * back, but not further than this: radians.
 */
const BEHIND = { upright: 0.08, crouched: 0.26, leaningBack: 0.25, soft: 0.1 } as const
/**
 * The feet of somebody who crouches are not below the head, but below the weight of a bent body: so much further back, metres.
 * Whoever walks like that bends further, so that the hips stay high enough for the legs to swing.
 */
const CROUCHED = { standing: 0.13, walking: 0.22 } as const
export const feetBehind = (crouch: number, walking: number): number => crouch * lerp(CROUCHED.standing, CROUCHED.walking, walking)
/** Whoever picks up something light keeps the legs straighter, and bends the back more instead: radians. */
const STOOPED = { perMetre: 2.4, most: 1.62 } as const
/** A walker leans a little into the way, radians for every m/s. Backwards hardly. */
const HASTE = { forward: 0.03, backward: 0.012 } as const
const hasteOf = (forward: number): number => forward * (forward > 0 ? HASTE.forward : HASTE.backward)
/** Somebody on the move does not lean back this much to see their feet: they step into the picture by themselves. */
const WALKING_BACK = 0.3
/** Whoever stands upright with a load in front of the body leans back: radians for every kilogram, and at most. Not with the back bent this far. */
const BALANCE = { perKilogram: 0.007, most: 0.17, bent: 0.4 } as const
/**
 * The feet step around the hips. Those are behind the middle of the player: by this, below the neck, in the direction of the view, and
 * by what a walker leans into the way, in the direction of the hips. Metres.
 */
export const NECK_BEHIND = NECK.behind
export const leanBehind = (forward: number): number => SPINE * hasteOf(forward)
/**
 * Where the weight of a body is, seen from above: this share of the way to its neck and of that to its feet, and so much less of
 * the way from the neck back to the hips. Rounded from the usual tables of the weight of head, trunk and limbs.
 */
const WEIGHT = { neck: 0.86, feet: 0.14, hips: 0.42 } as const
/**
 * It may be this far ahead of the ankles, and less with something that hangs or pulls in front of the body: metres, for every
 * kilogram and at most. The hips of somebody who stands on stretched legs are this high, metres.
 */
const SUPPORT = { ahead: 0.07, perKilogram: 0.004, most: 0.14, hips: 0.9 } as const
/**
 * The direction of a small shift of the head means little: then the back bends the way the chest looks. Also if the head is a little
 * behind the feet, as with a stone at the chest, because no back bends that way. Metres.
 */
const STRAIGHT = { any: 0.15, back: 0.3 } as const
/**
 * Hips and chest turn against each other with every step: the hip goes with the leg, the shoulder with the opposite one. The hip
 * drops on the side of the leg in the air, and moves above the one that carries. Radians and metres.
 */
const STEP = { hips: 0.085, chest: 0.07, drop: 0.07, aside: 0.02 } as const
/**
 * In a kick the hip goes with the leg, the back leans away from it, and the hips move above the other leg, whose knee bends.
 * Radians and metres.
 */
const KICKED = { hips: 0.22, lean: 0.24, aside: 0.05, down: 0.01 } as const
/**
 * Nobody on the move stretches the legs completely, or every landing would jerk the hips: they stay so much lower, most of all
 * for a runner and for somebody who feels the way backwards. Metres.
 */
const SOFT_KNEES = { walking: 0.007, running: 0.02, backwards: 0.03 } as const
const kneesGive = ({ size, running }: Sway, forward: number): number => size * lerp(lerp(SOFT_KNEES.walking, SOFT_KNEES.running, running), SOFT_KNEES.backwards, clamp01(-forward))
/** Nobody bends further to the side than this, radians: they turn toward the place first, this fast, per second. */
const TO_THE_SIDE = { most: 0.4, rate: 14 } as const
/** No back bends faster than this, and no body turns around it faster, whatever happens to head and feet: radians per second. */
const FASTEST = { bending: 8, turning: 11 } as const
/** The chest goes this share of the way with hips that are turned away from the view: the neck does the rest. */
export const CHEST_ALONG = 0.5
/**
 * Whoever lowers the head further than crouching alone does bends down for something, and does that with the chest toward it,
 * wherever the hips are turned: 0..1, from so many metres on.
 */
const BENT_DOWN = { from: 0.03, to: 0.2 } as const
export const bentDown = (height: number, crouch: number): number => smoothstep(BENT_DOWN.from, BENT_DOWN.to, lerp(EYES.upright, EYES.crouched, crouch) - height)
/**
 * Whoever sits leans ahead a little, and further on the way down and up, or they would fall onto the seat: the weight stays above the feet
 * until something else carries it. Radians. After the share `all` of the way nothing is left of how they stood.
 */
const ON_SEAT = { lean: 0.1, halfway: 0.42, all: 0.3 } as const
export const leanOnSeat = (share: number): number => ON_SEAT.lean * share + ON_SEAT.halfway * Math.sin(Math.PI * share)
/** The chest turns toward what a hand reaches for, radians. */
const REACHING = { share: 0.4, most: 0.4 } as const

/** How far chest and hips are turned to the left, away from the view and the feet, toward the place that the body bends to. Radians. */
export interface Turned { readonly chest: number; readonly hips: number }
export const NOT_TURNED: Turned = Object.freeze({ chest: 0, hips: 0 })
export interface Trunk { readonly pelvis: BonePose; readonly chest: BonePose }
export interface TrunkPosture {
  readonly feet: Vec3
  /** Eyes with the head held level. */
  readonly level: Vec3
  readonly yaw: number
  /** Direction of the hips. */
  readonly hips: number
  readonly pitch: number
  /** Speed ahead, seen from the hips, m/s. */
  readonly forward: number
  readonly sway: Sway
  readonly kicking: Kicking
  /** The chest is turned to the left by this, away from the view and along with the hips, radians. */
  readonly along: number
  /** The shoulders and the hips are turned to the left by this, radians. */
  readonly twist: number
  readonly turned: Turned
  /** 0: with the knees, as people lift a load; 1: with the back, as they pick up a stick. */
  readonly stoop: number
  /** What the arms carry in front of the body, or what pulls at them, kilograms. */
  readonly load: number
  /** Bent ahead at least this far over a trunk that is being climbed, radians. */
  readonly bend: number | null
  /** Where the feet can carry weight, seen from the point between them. */
  readonly support: readonly Vec3[]
  /** 0..1: how far they have gone down to crouch. */
  readonly crouch: number
  readonly seat: Seated | null
}

const crouchedAt = (height: number): number => clamp01((EYES.upright - height) / (EYES.upright - EYES.crouched))

/** Turned the way an upright body with this right side would be, and then tilted with the spine: no direction to bend to is special. */
const oriented = (position: Vec3, spine: Vec3, right: Vec3): BonePose => {
  const x = square(rotate(quatBetween(UP, spine), right), spine)
  return { position, rotation: quatFromAxes(x, spine, cross(x, spine)) }
}

/**
 * How far a back has to bend so that the neck is ahead of the hips by this share of its length. Nearly level it would have to bend
 * much further for every centimetre, and the hips would jump: from here on it only goes on as fast as it was.
 */
const NEARLY_LEVEL = 0.8
const bendFor = (share: number): number => {
  const more = Math.max(0, share - NEARLY_LEVEL)
  return Math.asin(Math.max(-1, share - more)) + more / Math.sqrt(1 - NEARLY_LEVEL * NEARLY_LEVEL)
}

/** The further ahead the neck is, the further the hips have to go back, or the body falls over: radians. As far as the legs are long enough. */
const leastLean = (neck: number, height: number, ankles: number, load: number): number => {
  const support = ankles + SUPPORT.ahead - Math.min(SUPPORT.most, load * SUPPORT.perKilogram)
  const back = (neck * WEIGHT.neck + ankles * WEIGHT.feet - support) / WEIGHT.hips
  return Math.min(bendFor(back / SPINE), Math.acos(clamp((height - SUPPORT.hips) / SPINE, 0, 1)))
}

/** How far somebody who looks along `yaw` has to turn to the left so that the spine is bent ahead, and to the side no more than people can. */
const turnToBend = (spine: Vec3, yaw: number): number => {
  const far = levelLength(spine)
  const side = Math.sin(TO_THE_SIDE.most)
  if (far <= side) return 0
  const off = turnBetween(yaw, Math.atan2(-spine.x, -spine.z))
  const most = Math.asin(side / far)
  return off - clamp(off, -most, most)
}
const turnedOn = (now: number, wanted: number, dt: number): number => {
  const most = FASTEST.turning * dt
  return turnBetween(0, now + clamp(turnBetween(now, wanted) * ease(TO_THE_SIDE.rate, dt), -most, most))
}
/** Chest and hips a moment later, for a body that is bent like this. */
export const turnToward = (now: Turned, spine: Vec3, yaw: number, hips: number, dt: number): Turned =>
  ({ chest: turnedOn(now.chest, turnToBend(spine, yaw), dt), hips: turnedOn(now.hips, turnToBend(spine, hips), dt) })

/** The top of the back, below and behind the eyes. */
const neckOf = ({ feet, level, yaw, pitch, sway, seat }: TrunkPosture): Vec3 => {
  const leftOver = (1 - crouchedAt(level.y - feet.y)) * lerp(1, WALKING_BACK, sway.size)
  const behind = scale(aheadOf(yaw), NECK.behind + NECK.back * nod(pitch) * leftOver)
  // The hips of a sitter stay where they are, wherever they look: so the neck does as well.
  return sub(level, add(scale(UP, NECK.below), seat ? lerp3(behind, scale(aheadOf(seat.yaw), NECK.behind), onSeat(seat)) : behind))
}
/** 0..1: how much of the posture is that of a sitter. */
const onSeat = ({ share }: Seated): number => smoothstep(0, ON_SEAT.all, share)
/** The back of somebody who sits down, sits or stands up. `standing` is what it would be without a seat. */
export const seatedSpine = (standing: Vec3, seat: Seated): Vec3 => {
  const lean = leanOnSeat(seat.share)
  return normalize(lerp3(standing, add(scale(UP, Math.cos(lean)), scale(aheadOf(seat.yaw), Math.sin(lean))), onSeat(seat)))
}

/** Direction of the back, from the hips up to the neck: it bends as far as it has to, and the hips stay above the feet. */
export const spineOf = (posture: TrunkPosture): Vec3 => {
  const { feet, level, yaw, hips, forward, sway, turned, stoop, load, support, bend, crouch, kicking, along } = posture
  const [crouched, neck] = [crouchedAt(level.y - feet.y), neckOf(posture)]
  const shift = vec3(neck.x - feet.x, 0, neck.z - feet.z)
  // A back bends where the chest looks, and that goes along with hips that are turned away.
  const front = aheadOf(yaw + along + turned.chest)
  const toward = normalize(add(shift, scale(front, STRAIGHT.any + clamp(-dot(shift, front), 0, STRAIGHT.back))))
  const wanted = clamp((NECK.standing - (neck.y - feet.y) - LEAN.from) * lerp(LEAN.perMetre, STOOPED.perMetre, stoop), 0, lerp(LEAN.most, STOOPED.most, stoop))
  // With the neck far enough ahead of the feet the hips are above them, however far the back bends.
  const room = (dot(shift, toward) + lerp(BEHIND.upright, BEHIND.crouched, crouched) + feetBehind(crouch, sway.size)) / SPINE
  const balanced = Math.max(-BEHIND.leaningBack, bendFor(room))
  const least = Math.max(bend ?? -Infinity, leastLean(dot(shift, toward), neck.y - feet.y, Math.max(...support.map((foot) => dot(foot, toward))), load))
  const lean = -softMin(-softMin(wanted, balanced, lerp(BEHIND.soft, LEAN.soft, crouched)), -least, LEAN.soft)
  const against = Math.min(BALANCE.most, load * BALANCE.perKilogram) * clamp01(1 - lean / BALANCE.bent)
  return normalize(add(scale(UP, Math.cos(lean)), add(scale(toward, Math.sin(lean)), scale(aheadOf(hips), hasteOf(forward) - against - kicking.leg * KICKED.lean))))
}
/** The back a moment later. The hips do not jump when the player turns around over something, or is stopped with one foot in the air. */
export const bentOn = (before: Vec3 | null, wanted: Vec3, dt: number): Vec3 => (before ? turnedToward(before, wanted, FASTEST.bending * dt) : wanted)

/** From the head downward along this back. */
export const trunkAlong = (spine: Vec3, posture: TrunkPosture): Trunk => {
  const { yaw, hips, forward, sway, turned, twist, kicking, along } = posture
  const [neck, step] = [neckOf(posture), (forward < 0 ? -1 : 1) * sway.ahead]
  const right = rightOf(hips + turned.hips + step * STEP.hips + twist * 0.5 + kicking.sign * kicking.leg * KICKED.hips)
  const aside = sway.weight * STEP.aside - kicking.sign * kicking.onOther * KICKED.aside
  const down = sway.dip + kneesGive(sway, forward) + kicking.onOther * KICKED.down
  const hip = add(sub(neck, scale(spine, SPINE)), add(scale(right, aside), scale(UP, -down)))
  return {
    pelvis: oriented(hip, spine, add(right, scale(UP, sway.weight * STEP.drop))),
    chest: oriented(sub(neck, scale(spine, BODY.neck - BODY.waist)), spine, rightOf(yaw + along + turned.chest - step * STEP.chest + twist)),
  }
}

export const socketOf = (chest: BonePose, side: Side, lift = 0): Vec3 =>
  add(chest.position, rotate(chest.rotation, vec3(signOf(side) * BODY.shoulder.x, BODY.shoulder.y - BODY.waist + lift, 0)))

/** Turns the chest around the neck, so that the shoulder comes closer to the thing that its hand reaches for. */
export const reachWith = (chest: BonePose, side: Side, target: Vec3, weight: number): BonePose => {
  const top = add(chest.position, rotate(chest.rotation, vec3(0, BODY.neck - BODY.waist, 0)))
  const [from, to] = [sub(socketOf(chest, side), top), sub(target, top)]
  const axis = cross(normalize(from), normalize(to))
  const sin = length(axis)
  if (sin < 1e-4) return chest
  const angle = Math.min(REACHING.most, Math.atan2(sin, dot(normalize(from), normalize(to))) * REACHING.share) * weight
  const turn = quatFromAxis(scale(axis, 1 / sin), angle)
  return { position: add(top, rotate(turn, sub(chest.position, top))), rotation: quatMultiply(turn, chest.rotation) }
}
