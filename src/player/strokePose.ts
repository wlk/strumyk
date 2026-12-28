import { add, clamp, cross, dot, lerp, lerp3, quatFromAxes, quatFromYaw, rotate, scale, smoothstep, softMin, sub, turnBetween, vec3, type Vec3 } from '../core/math'
import { FILTER, type PhysicsWorld } from '../physics/physicsWorld'
import { SHOVEL } from '../world/itemShapes'
import type { View } from './hands'
import { aheadOf } from './head'
import { square, type BonePose } from './skeleton'
import { shouldersOf, yawOf } from './stoop'
import type { Blade } from './strokes'

/** From the right hand, on the bar at the end of the handle, to the tip of the blade, metres. */
export const LONG = SHOVEL.tip - SHOVEL.grip

/**
 * The right hand of somebody who works above a spot stays that far ahead of the shoulders, metres: closer no arm has room to bend. It is
 * `beside` the line to the spot, but close to the feet, where the handle reaches along the ground only by `level`, at most by the share
 * `aslant` of that.
 */
const HAND = { ahead: 0.25, beside: 0.14, level: 0.2, aslant: 0.7 } as const
/** If there is another way, that hand stays this far below the shoulders, metres: higher up both arms are in front of the eyes. */
const LOWER = 0.1
/** At a spot this close the handle stands steeper by up to so much. Metres and radians. */
const CLOSE = { from: 1.6, to: 0.8, steeper: 0.3 } as const
/**
 * Close to the feet there is no room for a blade that is held up. One that gives way goes further `ahead`, metres, because soil slides
 * off all of it. If that is not enough it is held lower, down to these shares of the height.
 */
const GIVES = { ahead: 0.3, firm: 0.15, yielding: 0.65 } as const
/** Between lying as steep as it should and as flat as the arms need it, a handle changes over this much of its length, metres. */
const SOFT = 0.08
/** From a handle that stands steeper than this, radians, soil slides by itself: then the blade is turned over only by this share. */
const SLIDES = { from: 0.55, to: 1.05, share: 0.3 } as const
/**
 * With the blade beside the body: the right hand seen from the middle of the shoulders, but not lower above the ground than `low`,
 * and how high the tip is above the ground. The handle points `turn` to the left of the view, and is never steeper than `steepest`.
 * Metres and radians.
 */
const BESIDE = { right: 0.05, below: 0.38, ahead: 0.2, low: 0.32, above: 0.3, turn: 1.65, steepest: 0.7 } as const
/** From a spot this far away the blade does not come back that far, or it would have to fly. Metres and radians. */
const FAR_AWAY = { from: 1.4, to: 2.1, turn: 1.3 } as const
/** Somebody who crouches, with the shoulders this high above the ground, has their knees in front of them: hands and handle stay ahead of those. Metres. */
const CROUCHED = { from: 1.1, to: 0.7, ahead: 0.45 } as const
/** The furthest that the ground beside the body is looked for below the shoulders, metres. */
const DEEP = 2
/** A spot closer to the point below the shoulders than this, metres, has no direction. */
const BELOW = 0.05

/** A player who does not bend, how far somebody who digs stays bent all the time, and how far the ground beside them is below their shoulders, metres. */
export interface Stand { readonly view: View; readonly bent: Vec3; readonly room: number }
/** A shovel by its right hand, and the direction of the blade from there: the yaw of a view, and how steep it goes down, radians. */
interface Held { readonly hand: Vec3; readonly turn: number; readonly steep: number }

/**
 * Half a turn around the handle makes hardly any difference for a shovel. So the side that was up when the hand closed around the
 * bar stays up, and nobody has to let go of it to turn it round: 1 for the hollow side of the blade, -1 for its back.
 */
export type SideUp = 1 | -1
/** Right hand at `end`, blade in the direction `way`. Without `roll` the blade lies flat. */
export const shovelFrom = (end: Vec3, way: Vec3, roll: number, up: SideUp): BonePose => {
  const flat = square(vec3(0, up, 0), way)
  const face = add(scale(flat, Math.cos(roll)), scale(cross(way, flat), Math.sin(roll)))
  return { position: sub(end, scale(way, SHOVEL.grip)), rotation: quatFromAxes(way, face, cross(way, face)) }
}

/** What is left of the length of a handle along the ground if it goes down by `high`, and the other way round. */
const levelFor = (high: number): number => Math.sqrt(Math.max(0, LONG * LONG - Math.max(0, high) ** 2))
const highFor = levelFor
const softMax = (a: number, b: number): number => -softMin(-a, -b, SOFT)
/** Above the spot, or in it. `heading`: the direction of the spot, `far` away. */
const overSpot = (blade: Blade, spot: Vec3, heading: number, far: number, { view, bent }: Stand): Held => {
  const { beyond, gives } = blade
  const [ahead, angle] = [aheadOf(heading), blade.angle + CLOSE.steeper * (1 - smoothstep(CLOSE.to, CLOSE.from, far))]
  const [room, highest] = [far + beyond - dot(bent, ahead) - HAND.ahead, shouldersOf(view).middle.y + bent.y - LOWER - spot.y]
  const wanted = softMax(Math.cos(angle) * LONG, levelFor(highest - blade.up))
  const further = clamp(wanted - room, 0, GIVES.ahead * gives)
  const level = clamp(Math.min(wanted, room + further), HAND.level, LONG)
  const least = Math.min(blade.up, blade.up * lerp(GIVES.firm, GIVES.yielding, gives))
  const up = clamp(highest - highFor(level), least, blade.up)
  const turn = heading + Math.asin(Math.min(HAND.beside / level, HAND.aslant))
  const tip = add(vec3(spot.x, spot.y + up, spot.z), scale(ahead, beyond + further))
  return { hand: add(sub(tip, scale(aheadOf(turn), level)), vec3(0, highFor(level), 0)), turn, steep: Math.acos(level / LONG) }
}
/** Across the front of the body, with the blade beside it. */
const besideBody = ({ view, bent, room }: Stand, far: number): Held => {
  const [yaw, shoulders] = [yawOf(view), shouldersOf(view).middle]
  const ground = shoulders.y - room
  const ahead = lerp(CROUCHED.ahead, BESIDE.ahead, smoothstep(CROUCHED.to, CROUCHED.from, room))
  const { x, y, z } = add(add(shoulders, bent), rotate(quatFromYaw(yaw), vec3(BESIDE.right, -BESIDE.below, -ahead)))
  const hand = vec3(x, softMax(y, ground + BESIDE.low), z)
  return { hand, turn: yaw + lerp(BESIDE.turn, FAR_AWAY.turn, smoothstep(FAR_AWAY.from, FAR_AWAY.to, far)), steep: Math.asin(clamp((hand.y - ground - BESIDE.above) / LONG, 0, BESIDE.steepest)) }
}

/** The shovel of somebody who works at a spot. */
export const strokeWith = (blade: Blade, spot: Vec3, stand: Stand, up: SideUp): BonePose => {
  const from = shouldersOf(stand.view).middle
  const far = Math.hypot(spot.x - from.x, spot.z - from.z)
  const front = overSpot(blade, spot, far > BELOW ? Math.atan2(from.x - spot.x, from.z - spot.z) : yawOf(stand.view), far, stand)
  const back = besideBody(stand, far)
  // The blade does not take the short way through the legs, but goes around the body.
  const [turn, steep] = [front.turn + turnBetween(front.turn, back.turn) * blade.side, lerp(front.steep, back.steep, blade.side)]
  const roll = blade.roll * lerp(1, SLIDES.share, smoothstep(SLIDES.from, SLIDES.to, steep))
  return shovelFrom(lerp3(front.hand, back.hand, blade.side), add(scale(aheadOf(turn), Math.cos(steep)), vec3(0, -Math.sin(steep), 0)), roll, up)
}
/** How far the ground beside somebody who digs is below their shoulders, metres: the blade does not go through a slope there. */
export const roomBeside = (world: PhysicsWorld, view: View): number => {
  const from = shouldersOf(view).middle
  return world.castRay(add(from, scale(aheadOf(yawOf(view) + BESIDE.turn), LONG)), vec3(0, -1, 0), DEEP, FILTER.solid)?.distance ?? DEEP
}
