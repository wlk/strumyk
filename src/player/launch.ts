import { add, clamp, clamp01, length, lerp, minimumJerk, normalize, quatFromYaw, quatInverse, quatMix, quatMultiply, rotate, scale, smoothstep, sub, vec3, type Quat, type Vec3 } from '../core/math'
import { FILTER, STEP, type Item, type PhysicsWorld } from '../physics/physicsWorld'
import { lumpOf } from '../world/shapes'
import { heldAt, holdOf, mixHolds, placeOf, type Hold } from './carrying'
import type { Grasp } from './grasp'
import type { View } from './hands'
import type { BonePose } from './skeleton'
import { yawOf } from './stoop'

export const THROW = {
  /** Release speed for a mass in kilograms and a charge of 0..1. */
  speed: (mass: number, charge: number): number =>
    lerp(0.25, 1, clamp(charge, 0, 1)) * clamp(17 / (1 + mass * 0.16), 2.6, 16),
  chargeSeconds: 0.9,
} as const
/** The arm gets no faster and no slower than this from the shoulder to the point where it lets go, seconds. */
const SECONDS = { least: 0.12, most: 0.42 } as const
/** Throws fly to the point under the crosshair, not beside it. */
const AIM = { range: 30, nearest: 2, lift: 0.07 } as const
/**
 * What is put down goes a little toward the crosshair, too, instead of falling at the feet: its speed when the hands open, m/s.
 * A stone that needs both hands gets less of it, kilograms.
 */
const SET_DOWN = { light: 1.2, heavy: 0.7, from: 4, to: 8 } as const
/** Part of the speed of a runner that goes into the throw. */
const CARRIED = 0.7
/** A thing keeps the turn that the hand gave it, but no more than this, radians per second. */
const MOST_SPIN = 14
/** Between a thing that is let go and a trunk, metres. */
const CLEAR = 0.04
/** Things lie on what faces up more than this: the y of its normal. */
export const FACING_UP = 0.5

const NOT_TURNED = quatFromYaw(0)
/** A thing seen from the eyes of the player who holds it and looks ahead, and how fast it moves there, m/s. */
export interface InHand extends BonePose { readonly speed: Vec3 }
/** `before`: one step earlier, if it was in the same hands then. */
export const seenInHand = ({ position: at, rotation }: BonePose, view: View, before: InHand | null, dt: number): InHand => {
  const back = quatInverse(quatFromYaw(yawOf(view)))
  const position = rotate(back, sub(at, view.eye))
  return { position, rotation: quatMultiply(back, rotation), speed: before && dt > 0 ? scale(sub(position, before.position), 1 / dt) : vec3(0, 0, 0) }
}

/** A throw from the shoulder to the moment when the hand opens. */
export interface Launch {
  readonly item: Item
  readonly grasp: Grasp
  /** Where it began, and how it was held there. */
  readonly from: InHand
  readonly hold: Hold
  readonly turn: Quat
  /** The thing may have been on its way up still: this much of it was done, 0..1, and it was turned further by so much. */
  readonly lifted: number
  readonly askew: Quat
  readonly charge: number
  readonly carried: Vec3
  readonly seconds: number
  readonly time: number
}

/** How far the hands go back for a throw of this strength: the first part of the way is the quickest. */
export const windUp = (charge: number): number => 1 - (1 - clamp01(charge)) ** 2

/** From the middle of a stone to its side, or a little more than the thickness of a stick, metres. */
export const sizeOf = ({ shape, scale: size }: Item): number => {
  const lump = lumpOf(shape)
  return lump ? Math.max(lump.radii.x, lump.radii.z) * size : 0.06
}
/** Keep the item on the player's side of any trunk between eye and hand. */
export const safeRelease = (world: PhysicsWorld, item: Item, view: View, hand: Vec3): Vec3 => {
  const offset = sub(hand, view.eye)
  const distance = length(offset)
  const direction = normalize(offset)
  const size = sizeOf(item)
  const wall = world.castRay(view.eye, direction, distance + size, FILTER.solid)
  // Also look straight ahead: the item flies along the view, not along the arm.
  const ahead = world.castRay(view.eye, view.direction, distance + size, FILTER.solid)
  const free = Math.min(wall?.distance ?? Infinity, ahead?.distance ?? Infinity) - size - CLEAR
  return free >= distance ? hand : add(view.eye, scale(direction, Math.max(0, free)))
}

/** Where a thing falls from that is let go softly: from where it is, but not from inside a trunk or from behind it. What it lies on is not in its way. */
export const fallsFrom = (world: PhysicsWorld, item: Item, view: View): Vec3 => {
  const at = item.body.translation()
  const way = sub(at, view.eye)
  const hit = world.castRay(view.eye, normalize(way), length(way) + sizeOf(item), FILTER.solid)
  const isBelow = hit && hit.distance > length(way) && hit.normal.y > FACING_UP
  return !hit || isBelow ? at : safeRelease(world, item, view, at)
}

const speedOf = (item: Item, charge: number): number => THROW.speed(item.mass, charge)
/** The hand opens where it does for a full throw, or a little earlier. */
const openingOf = ({ item, charge }: Pick<Launch, 'item' | 'charge'>): Hold => mixHolds(holdOf(item, 'carried'), holdOf(item, 'thrown'), 0.5 + 0.5 * windUp(charge))
const opensAt = (launch: Pick<Launch, 'item' | 'charge' | 'turn'>, view: View): Vec3 => placeOf(launch.item, view, openingOf(launch), launch.turn).position
/** The direction from a place to the point under the crosshair, and a little above it. */
const toAim = (world: PhysicsWorld, view: View, from: Vec3): Vec3 => {
  const hit = world.castRay(view.eye, view.direction, AIM.range)
  const target = add(view.eye, scale(view.direction, Math.max(AIM.nearest, hit?.distance ?? AIM.range)))
  return normalize(add(normalize(sub(target, from)), vec3(0, AIM.lift, 0)))
}
const velocityFrom = (world: PhysicsWorld, item: Item, view: View, start: Vec3, charge: number): Vec3 => scale(toAim(world, view, start), speedOf(item, charge))

/** How a thing moves that is let go softly at `from`: toward the point under the crosshair, m/s. Then it falls. */
export const setDownFrom = (world: PhysicsWorld, item: Item, view: View, from: Vec3): Vec3 =>
  scale(toAim(world, view, from), lerp(SET_DOWN.light, SET_DOWN.heavy, smoothstep(SET_DOWN.from, SET_DOWN.to, item.mass)))

/** Goes on from where the thing is, with the speed and the turn that it has there. */
export const beginLaunch = (world: PhysicsWorld, begun: Omit<Launch, 'askew' | 'seconds' | 'time'>, view: View, twist: number): Launch => {
  const { item, charge, from } = begun
  const yaw = quatFromYaw(yawOf(view))
  const way = length(sub(opensAt(begun, view), add(view.eye, rotate(yaw, from.position))))
  // Evenly faster from rest to the speed of the throw: twice the way through that speed.
  const launch = { ...begun, askew: NOT_TURNED, time: 0, seconds: clamp((2 * way) / speedOf(item, charge), SECONDS.least, SECONDS.most) }
  const straight = launchAt(world, launch, view, twist).rotation
  return { ...launch, askew: quatMultiply(quatInverse(straight), quatMultiply(yaw, from.rotation)) }
}

const shareOf = ({ time, seconds }: Launch): number => clamp01(time / seconds)
/** How the arm holds the thing on its way: from drawn back to nearly straight. */
export const holdDuring = (launch: Launch): Hold => mixHolds(launch.hold, openingOf(launch), minimumJerk(shareOf(launch)))
/** What was left of lifting it is done on the way. */
export const liftedDuring = (launch: Launch): number => lerp(launch.lifted, 1, minimumJerk(shareOf(launch)))

export interface Flight extends BonePose { readonly velocity: Vec3 }
/** Cubic between two places, with the given speeds there. */
const swing = (from: number, before: number, to: number, after: number, t: number): number => {
  const [t2, t3] = [t * t, t * t * t]
  return from * (2 * t3 - 3 * t2 + 1) + before * (t3 - 2 * t2 + t) + to * (3 * t2 - 2 * t3) + after * (t3 - t2)
}
/**
 * The thing in the hand that throws it. At the end of the way it moves exactly as fast as the thing that flies away, and
 * into the same direction: nothing jumps when the hand opens. `twist` is the turn of the shoulders, radians.
 */
export const launchAt = (world: PhysicsWorld, launch: Launch, view: View, twist: number): Flight => {
  const { item, turn, charge, seconds, carried } = launch
  const [t, yaw] = [shareOf(launch), quatFromYaw(yawOf(view))]
  const [from, moving] = [add(view.eye, rotate(yaw, launch.from.position)), rotate(yaw, launch.from.speed)]
  const to = safeRelease(world, item, view, opensAt(launch, view))
  const thrown = velocityFrom(world, item, view, to, charge)
  const way = (axis: 'x' | 'y' | 'z'): number => swing(from[axis], moving[axis] * seconds, to[axis], thrown[axis] * seconds, t)
  const lying = { position: vec3(way('x'), way('y'), way('z')), rotation: quatMultiply(yaw, turn) }
  // The arm goes wherever the thing goes now, bent or not.
  const { position, rotation } = heldAt(lying, launch.grasp(liftedDuring(launch)), view, { ...holdDuring(launch), wrists: Infinity }, twist)
  return {
    position, rotation: quatMultiply(rotation, quatMix(NOT_TURNED, launch.askew, 1 - minimumJerk(t))),
    velocity: add(thrown, scale(vec3(carried.x, 0, carried.z), CARRIED)),
  }
}

/** The turn that a thing gets from the hand in its last moment there: axis times radians per second. */
export const spinOf = (world: PhysicsWorld, launch: Launch, view: View, twist: number): Vec3 => {
  const [before, now] = [launch.seconds - STEP, launch.seconds].map((time) => launchAt(world, { ...launch, time }, view, twist).rotation)
  const { x, y, z, w } = quatMultiply(now!, quatInverse(before!))
  const sin = Math.hypot(x, y, z)
  if (sin < 1e-6) return vec3(0, 0, 0)
  const speed = Math.min(MOST_SPIN, (2 * Math.atan2(sin, Math.abs(w))) / STEP)
  return scale(vec3(x, y, z), (Math.sign(w) * speed) / sin)
}
