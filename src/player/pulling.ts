import { add, clamp, clamp01, cross, dot, ease, length, lerp, lerp3, minimumJerk, normalize, quatInverse, rotate, scale, smoothstep, sub, vec3, type Vec3 } from '../core/math'
import type { Item, PhysicsWorld } from '../physics/physicsWorld'
import type { WoodShape } from '../world/itemShapes'
import { placeOn, roomOn, type WoodPlace } from './alongWood'
import { nearEndOf, passingOf, turnAside, type NearEnd } from './besideBody'
import type { Grips } from './grips'
import { handOn } from './handle'
import type { HandPose } from './handPose'
import type { View } from './hands'
import { aheadOf, rightOf } from './head'
import { signOf, type BonePose, type Side } from './skeleton'
import { canReach, levelEyes, shouldersOf, yawOf } from './stoop'

const GRAVITY = 9.81
/** Spring that pulls a dragged branch, tuned per kilogram so light and heavy ones feel alike. */
const DRAG = { stiffness: 62, damping: 13, maxForce: 300, perKilogram: 60, breakAt: 2.2 } as const
/**
 * Two hands side by side also keep the wood level, and from rolling: turning force for every radian and radian per second, by
 * kilogram, and the most that wrists can do, newton metres. Without it a log that is lifted at its middle would tip over.
 */
const WRISTS = { level: 8, damping: 3, most: 42, roll: 6 } as const
/**
 * Where the hands pull to, seen from the eyes of a level head, metres: in front of the body, or beside the hip for wood that goes
 * past it, where both forearms point down to it and not along it. What they carry hangs lower, by the weight of it that the
 * spring has to hold. So light wood is held at the height of the elbows, and heavy wood hangs from straight arms.
 */
const HANDS = {
  light: { mass: 6, front: { ahead: 0.45, below: 0.36 }, hip: { ahead: 0.34, below: 0.57 } },
  heavy: { mass: 22, front: { ahead: 0.42, below: 0.68 }, hip: { ahead: 0.26, below: 0.72 } },
} as const
/** Between the middle of the body and wood that goes past it, metres. */
const ASIDE = 0.2
/** The arms stay straight, and the wood comes up as fast as legs and back can straighten. */
const LIFT_SECONDS = 0.95
/** Half the distance between the hands on the wood, and by how much two hands reach less far than one, metres. */
const APART = 0.12
const LESS_FAR = 0.1
/**
 * Hands take wood that they can lift where it is balanced if that is closer than this, metres: side by side they cannot keep it
 * level anywhere else. They never go beyond that place on wood that points at the player this much: its heavy end would hang
 * down on their feet.
 */
const BALANCE = { near: 0.45, pointing: 0.5 } as const
/** From where on the wood holds the player back, and where it does so completely, metres from where the hands would like to have it. */
const TETHER = { from: 0.1, to: 0.35 } as const
/** The wood that was grabbed can turn around this far before the hands change sides, or before a hand turns around. */
const CHANGES = { sides: -0.5, thumb: -0.12 } as const
/** A thumb points to the middle of the body on wood that lies across, and away from the arm on wood that points ahead. */
const THUMB = { inward: 0.8, away: 1 } as const

/** Wood in both hands, seen from the wood. */
export interface Pull {
  /** The middle between the hands, and the direction from one to the other. */
  readonly middle: Vec3
  readonly axis: Vec3
  /** What each hand holds: the one at the end of the axis, and the other one. The wood is crooked. */
  readonly ahead: WoodPlace
  readonly behind: WoodPlace
  /** From one end of the wood to the other, metres. */
  readonly long: number
  /** Which end of the axis is to the right of the player: +1 or -1. */
  readonly right: 1 | -1
  /** Which end of the axis each thumb points to. */
  readonly thumbs: Readonly<Record<Side, 1 | -1>>
}

/** Direction from the shoulders to the wood: that of the forearms. */
const reachTo = (item: Item, middle: Vec3, view: View): Vec3 =>
  normalize(sub(add(item.body.translation(), rotate(item.body.rotation(), middle)), shouldersOf(view).middle))
/** How well a thumb points along the axis, from -1.3 to 1.3. */
const thumbOn = (side: Side, axis: Vec3, reach: Vec3, view: View): number =>
  dot(axis, add(scale(rightOf(yawOf(view)), -signOf(side) * THUMB.inward), scale(reach, THUMB.away)))

/** Where people take hold of wood that they grab at this distance along its axis. */
const heldAt = ({ body, mass }: Item, wished: number, view: View): number => {
  const balance = body.localCom().x
  const away = dot(rotate(body.rotation(), vec3(1, 0, 0)), aheadOf(yawOf(view)))
  const isBehind = Math.abs(away) > BALANCE.pointing && (wished - balance) * away > 0
  const isLight = mass * GRAVITY < DRAG.maxForce && canReach(view, body.worldCom())
  return isBehind || (isLight && Math.abs(wished - balance) < BALANCE.near) ? balance : wished
}
/** Shares of the distance between the hands. */
const CLOSER = [0, 0.25, 0.5, 0.75, 1] as const
/** Both hands have to get there: on wood that points away from the player they take hold as much closer as they must. */
const withinReach = ({ body }: Item, x: number, view: View): number => {
  const gets = (at: number): boolean => canReach(view, add(body.translation(), rotate(body.rotation(), vec3(at, 0, 0))), -LESS_FAR)
  const far = [-APART, APART].find((hand) => !gets(x + hand)) ?? 0
  return x - far * (CLOSER.find((share) => gets(x + far * (1 - share))) ?? 1)
}

/** Both hands close to the point where somebody grabs the wood. */
export const beginPull = (item: Item, shape: WoodShape, point: Vec3, view: View): Pull => {
  const anchor = rotate(quatInverse(item.body.rotation()), sub(point, item.body.translation()))
  const x = roomOn(shape, item.scale, withinReach(item, heldAt(item, anchor.x, view), view), [-APART, APART])
  const [behind, ahead] = [placeOn(shape, item.scale, x - APART), placeOn(shape, item.scale, x + APART)]
  const [middle, axis] = [lerp3(behind.middle, ahead.middle, 0.5), normalize(sub(ahead.middle, behind.middle))]
  const [lying, reach] = [rotate(item.body.rotation(), axis), reachTo(item, middle, view)]
  const thumb = (side: Side): 1 | -1 => (thumbOn(side, lying, reach, view) >= 0 ? 1 : -1)
  const nodes = shape.limbs[0]!
  return { middle, axis, ahead, behind, long: (nodes.at(-1)!.x - nodes[0]!.x) * item.scale, right: dot(lying, rightOf(yawOf(view))) >= 0 ? 1 : -1, thumbs: { left: thumb('left'), right: thumb('right') } }
}

const other = (end: 1 | -1): 1 | -1 => (end > 0 ? -1 : 1)
/** Hands change sides when the player has walked around to the other side of the wood, and turn around when it points elsewhere. The same pull if nothing changes. */
export const turnedPull = (pull: Pull, item: Item, view: View): Pull => {
  const { axis, middle, right, thumbs } = pull
  const [lying, reach] = [rotate(item.body.rotation(), axis), reachTo(item, middle, view)]
  const sides = dot(lying, scale(rightOf(yawOf(view)), right)) < CHANGES.sides
  const turns = (side: Side): boolean => thumbOn(side, lying, reach, view) * thumbs[side] < CHANGES.thumb
  if (!sides && !turns('left') && !turns('right')) return pull
  const thumb = (side: Side): 1 | -1 => (turns(side) ? other(thumbs[side]) : thumbs[side])
  return { ...pull, right: sides ? other(right) : right, thumbs: { left: thumb('left'), right: thumb('right') } }
}

/** Palms press from above, at least a little. */
const FROM_ABOVE = vec3(0, -0.45, 0)
/** The shoulders turn along with wood that lies askew: this much of the way, and at most, radians. */
const PARALLEL = { share: 0.5, most: 0.6 } as const

/** How far the shoulders turn to the left so that they are more or less parallel to the wood: then both arms are long enough. Radians. */
export const turnToWood = ({ axis, right }: Pull, item: Item, view: View): number => {
  const [toRight, yaw] = [scale(rotate(item.body.rotation(), axis), right), yawOf(view)]
  const askew = Math.atan2(dot(toRight, aheadOf(yaw)), Math.max(0, dot(toRight, rightOf(yaw))))
  return clamp(askew * PARALLEL.share, -PARALLEL.most, PARALLEL.most)
}

/** Both hands around the wood, from above, side by side. `twist`: the shoulders are turned to the left by this, radians. */
export const gripsOnWood = ({ ahead, behind, right, thumbs }: Pull, at: BonePose, view: View, twist: number): Grips => {
  const [shoulders, yaw] = [shouldersOf(view, twist), yawOf(view)]
  const hold = (side: Side): HandPose => {
    const { middle, axis, radius } = right * signOf(side) > 0 ? ahead : behind
    const handle = { place: add(at.position, rotate(at.rotation, middle)), toThumb: scale(rotate(at.rotation, axis), thumbs[side]), radius }
    return handOn(handle, { side, at: shoulders[side], yaw }, FROM_ABOVE)
  }
  return { left: hold('left'), right: hold('right') }
}

/** Where the hands would like to have the wood. `passing`: how much it goes past the body, and on which side. */
const goalOf = (view: View, mass: number, passing: number): Vec3 => {
  const [{ light, heavy }, yaw, weight] = [HANDS, yawOf(view), smoothstep(HANDS.light.mass, HANDS.heavy.mass, mass)]
  const wished = (what: 'ahead' | 'below'): number => lerp(lerp(light.front[what], heavy.front[what], weight), lerp(light.hip[what], heavy.hip[what], weight), Math.abs(passing))
  return add(levelEyes(view), add(add(scale(aheadOf(yaw), wished('ahead')), scale(rightOf(yaw), ASIDE * passing)), vec3(0, -wished('below'), 0)))
}
interface Stretch { readonly at: Vec3; readonly stretch: Vec3; readonly near: NearEnd | null }
const stretchOf = (world: PhysicsWorld, item: Item, pull: Pull, view: View): Stretch => {
  const at = world.toWorld(item, pull.middle)
  const near = item.shape.kind === 'rock' ? null : nearEndOf(item, item.shape, at, shouldersOf(view).middle)
  return { at, near, stretch: sub(goalOf(view, item.mass, near ? passingOf(near) : 0), at) }
}

/** The wood is too far away to be held any longer. */
export const isTorn = (world: PhysicsWorld, item: Item, pull: Pull, view: View): boolean => length(stretchOf(world, item, pull, view).stretch) > DRAG.breakAt

/** How far the wood still has to come up when the hands close around it. */
export const beginLift = (world: PhysicsWorld, item: Item, pull: Pull, view: View): Vec3 => stretchOf(world, item, pull, view).stretch
/** Share of that which is left `seconds` later. */
export const leftToLift = (seconds: number): number => 1 - minimumJerk(seconds / LIFT_SECONDS)

/** Wood that is too heavy to be lifted moves best if it is pulled and lifted nearly as much: at most this share of the strength pulls it along, the rest lifts. */
const PULLING = 0.77
const within = ({ x, y, z }: Vec3, limit: number): Vec3 => {
  const along = Math.hypot(x, z)
  const share = Math.min(1, (limit * PULLING) / Math.max(1e-6, along))
  const lifting = Math.sqrt(Math.max(0, limit * limit - (along * share) ** 2))
  return vec3(x * share, clamp(y, -lifting, lifting), z * share)
}

/** What hangs in the hands is this far ahead of the feet, metres. */
const LEVER = 0.4
/** Height of the eyes above the ground that somebody stands on, metres: hands that pull further up tip the body over more easily. */
const EYES = 1.64
/**
 * `moving` is the speed of the player: the hands move along with the body. They are still `left` away from where they want to have
 * the wood. Returns what that means for the balance of the body: like this many kilograms in front of it.
 */
export const pullAlong = (world: PhysicsWorld, item: Item, pull: Pull, view: View, moving: Vec3, left: Vec3, dt: number): number => {
  const { at, stretch: whole, near } = stretchOf(world, item, pull, view)
  const stretch = sub(whole, left)
  const velocity = sub(item.body.velocityAtPoint(at), moving)
  const force = add(scale(stretch, DRAG.stiffness * item.mass), scale(velocity, -DRAG.damping * item.mass))
  const limit = Math.min(DRAG.maxForce, item.mass * DRAG.perKilogram)
  const used = within(force, limit)
  item.body.applyImpulseAtPoint(scale(used, dt), at, true)
  holdLevel(item, pull, dt)
  if (near) turnAside(item, near, pull.long, dt)
  const height = Math.max(0, at.y - view.eye.y + EYES)
  return Math.max(0, used.y - (dot(used, aheadOf(yawOf(view))) * height) / LEVER) / GRAVITY
}

const holdLevel = ({ body, mass }: Item, pull: Pull, dt: number): void => {
  const axis = rotate(body.rotation(), pull.axis)
  const spin = body.angvel()
  const rolling = scale(axis, dot(spin, axis))
  // Turns the axis toward its own shadow on level ground.
  const wanted = sub(scale(cross(axis, normalize(vec3(axis.x, 0, axis.z))), WRISTS.level), scale(sub(spin, rolling), WRISTS.damping))
  const torque = scale(wanted, mass)
  body.applyTorqueImpulse(scale(length(torque) > WRISTS.most ? scale(normalize(torque), WRISTS.most) : torque, dt), true)
  body.setAngvel(sub(body.angvel(), scale(rolling, ease(WRISTS.roll, dt))), true)
}

/** Share of the speed that is left for somebody who walks along `way`: arms do not get longer, so nobody walks away from wood that stays where it is. */
export const heldBack = (world: PhysicsWorld, item: Item, pull: Pull, view: View, way: Vec3): number => {
  const { stretch } = stretchOf(world, item, pull, view)
  const flat = Math.hypot(stretch.x, stretch.z)
  const away = flat > 1e-6 ? (stretch.x * way.x + stretch.z * way.z) / flat : 0
  return away <= 0 ? 1 : 1 - away * clamp01((flat - TETHER.from) / (TETHER.to - TETHER.from))
}
