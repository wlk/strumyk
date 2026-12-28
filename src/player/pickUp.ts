import RAPIER from '@dimforge/rapier3d-compat'
import { add, clamp01, length, lerp, lerp3, minimumJerk, moveToward, normalize, quatFromYaw, quatInverse, quatLerp, quatMultiply, quatNear, rotate, scale, smoothstep, sub, vec3, type Quat, type Vec3 } from '../core/math'
import type { Item, PhysicsWorld } from '../physics/physicsWorld'
import { lumpOf } from '../world/shapes'
import { carriedBy, turnFor } from './carrying'
import { graspOf, onThing, roughGrips, type Grasp } from './grasp'
import type { View } from './hands'
import type { Reach } from './reach'
import type { BonePose, Side } from './skeleton'
import { bendTo, getThere, levelEyes, shouldersOf, withRoom, yawOf } from './stoop'

/** Seconds: a hand needs longer for what is further away, and heavy things are lifted slowly. */
const REACHING = { least: 0.3, perMetre: 0.35 } as const
const LIFTING = { light: 0.42, heavy: 0.9, heavyFrom: 25, perMetre: 0.2 } as const
/** Into the backpack and out of it, seconds. */
const PACKING = { reaching: 0.2, lifting: 0.3 } as const
/** The body is down a little before the hand closes. */
const BODY_LEADS = 0.88
/** The foot in front stays there until only this part of the way up is left. */
export const ALMOST_UPRIGHT = 0.3
/**
 * Metres: the hands wait for something that they do not quite reach, and give it up when it is too far away. What is even
 * further away was left behind by a jump to another place, and comes along.
 */
const FAR = { givenUp: 2.3, jumped: 5 } as const
/** Whoever walks on takes a thing along as soon as the hands have it, but not with a jerk: seconds until it is as fast as they are. */
const TAKEN_ALONG = 0.25
/** The body goes after a thing that falls down, or that the player turns away from, but it does not dive: metres per second. */
export const GOES_AFTER = 2.5
/** Then the hands stop after this part of the way, and only for so long, seconds. */
const ALMOST_THERE = 0.98
const PATIENCE = 1
/**
 * An arm must have this much left for a thing that is offered, metres. `exact`: it may still creep a little. `rough`: enough for
 * grips that are only guessed, tried out with every shape in `tests/reaching.test.ts`. Long pieces of bark need the most.
 */
const SPARE = { exact: 0.02, rough: 0.09 } as const

/** Where something is for a player who would see this without bending, and sees that at the moment. */
export type Place = (upright: View, bent: View) => BonePose

/** A thing on its way from one place to another, in the hands of the player. */
export interface PickUp {
  readonly item: Item
  readonly grasp: Grasp
  readonly hands: readonly Side[]
  /** How it will be turned in the hands of a player who looks ahead. */
  readonly turn: Quat
  /** Seconds since it began, and how long both parts of it take: reaching for the thing, and lifting it. */
  readonly time: number
  readonly reaching: number
  readonly lifting: number
  /** How far the body has to bend for it. */
  readonly bend: Vec3
  /** Where the hands took it. Null as long as it lies on its own. */
  readonly from: Place | null
  /** For how long it has been out of reach for hands that were almost there, seconds. */
  readonly waited: number
  /** The whole turn that it makes on its way, as of the last step. Half a turn can go in two directions: it keeps to the one that it began with. */
  readonly turns: Quat
}

const NOT_BENT = vec3(0, 0, 0)
const NOT_TURNED = quatFromYaw(0)
export const poseOf = ({ body }: Item): BonePose => ({ position: body.translation(), rotation: body.rotation() })
export const bendFor = (world: PhysicsWorld, view: View, grasp: Grasp, at: BonePose): Vec3 => withRoom(world, view.eye, bendTo(view, onThing(grasp(0), at)))

/** Somewhere near the player, however they turn from now on. */
const besidePlayer = (view: View, { position, rotation }: BonePose): Place => {
  const back = quatInverse(quatFromYaw(yawOf(view)))
  const seen = { position: rotate(back, sub(position, view.eye)), rotation: quatMultiply(back, rotation) }
  return (_, now) => {
    const yaw = quatFromYaw(yawOf(now))
    return { position: add(now.eye, rotate(yaw, seen.position)), rotation: quatMultiply(yaw, seen.rotation) }
  }
}

/** Where the hands closed around it. The wrists turn it from then on, together with the player, who takes it `along`: 0..1. */
const inHands = (view: View, { position, rotation }: BonePose, along: number): Place => {
  const [eyes, seen] = [levelEyes(view), quatMultiply(quatInverse(quatFromYaw(yawOf(view))), rotation)]
  return (now) => ({ position: add(position, scale(sub(levelEyes(now), eyes), along)), rotation: quatMultiply(quatFromYaw(yawOf(now)), seen) })
}

/** For somebody who is bent that far. */
export const secondsToLift = ({ mass }: Item, bend: Vec3): number =>
  lerp(LIFTING.light, LIFTING.heavy, clamp01(mass / LIFTING.heavyFrom)) + LIFTING.perMetre * length(bend)
/** How the hands take something that lies there. */
const graspOnGround = (item: Item, hands: readonly Side[], turn: Quat, view: View): Grasp => {
  const yaw = quatInverse(quatFromYaw(yawOf(view)))
  const at = poseOf(item)
  const reach = rotate(yaw, normalize(sub(at.position, shouldersOf(view).middle)))
  return graspOf(item, { lain: quatMultiply(yaw, at.rotation), held: turn, reach, hands, ...carriedBy(item, hands) })
}
/**
 * Whether these hands would get to something that lies there. Only what passes may be offered to the player: the hands give up
 * the rest after a second. It is asked in every picture, so for stones and the like it is a guess on the safe side.
 */
export const isInReach = (world: PhysicsWorld, item: Item, hands: readonly Side[], view: View): boolean => {
  const lump = lumpOf(item.shape)
  const grips = lump ? roughGrips(lump, item, hands, quatFromYaw(yawOf(view)))
    : onThing(graspOnGround(item, hands, turnFor(item, view, item.body.rotation(), hands[0]), view)(0), poseOf(item))
  return getThere(view, withRoom(world, view.eye, bendTo(view, grips)), grips, lump ? SPARE.rough : SPARE.exact)
}
/** Reach for something that lies there. */
export const fromGround = (world: PhysicsWorld, item: Item, hands: readonly Side[], turn: Quat, view: View): PickUp => {
  const grasp = graspOnGround(item, hands, turn, view)
  const bend = bendFor(world, view, grasp, poseOf(item))
  return { item, grasp, hands, turn, bend, time: 0, from: null, waited: 0, turns: NOT_TURNED, reaching: REACHING.least + REACHING.perMetre * length(bend), lifting: secondsToLift(item, bend) }
}
/** Take something out of the backpack. */
export const fromPack = (item: Item, grasp: Grasp, hands: readonly Side[], turn: Quat, from: Place): PickUp =>
  ({ item, grasp, hands, turn, from, bend: NOT_BENT, time: 0, waited: 0, turns: NOT_TURNED, reaching: PACKING.reaching, lifting: PACKING.lifting })
/** Take something that is in the hands already to another place: they stay on it where they are. */
export const fromHand = (before: PickUp, view: View): PickUp => {
  const grips = before.grasp(liftedAt(before))
  return { ...before, grasp: () => grips, from: besidePlayer(view, poseOf(before.item)), bend: NOT_BENT, turns: NOT_TURNED, time: 0, reaching: 0, lifting: PACKING.lifting }
}

/** How far the hands are on their way to the thing, 0..1, and the thing on its way up. `ago` seconds earlier. */
export const reachedAt = ({ time, reaching }: PickUp, ago = 0): number => (reaching > 0 ? clamp01((time - ago) / reaching) : 1)
export const liftedAt = ({ time, reaching, lifting }: PickUp, ago = 0): number => minimumJerk((time - ago - reaching) / lifting)
/** The thing moves with the hands: it has left the ground, or the backpack. */
export const isHeld = (pickUp: PickUp): boolean => pickUp.from !== null && reachedAt(pickUp) >= 1
export const hasBegun = ({ time }: PickUp): boolean => time > 0
export const isDone = ({ time, reaching, lifting }: PickUp): boolean => time >= reaching + lifting
/** The player has gone away from the thing before the hands got there, or it has gone away from the player. */
export const isGivenUp = ({ item, from, waited }: PickUp, view: View): boolean => {
  const { x, z } = sub(item.body.translation(), view.eye)
  const far = Math.hypot(x, z)
  return !from && (waited > PATIENCE || (far > FAR.givenUp && far < FAR.jumped))
}

/** How far the body is bent, 0..1: down with the hands, up with the thing. */
const bentAt = (pickUp: PickUp, ago: number): number => minimumJerk(reachedAt(pickUp, ago) / BODY_LEADS) * (1 - liftedAt(pickUp, ago))
export const bendAt = (pickUp: PickUp, ago = 0): Vec3 => scale(pickUp.bend, bentAt(pickUp, ago))
/** What the feet stand for: whoever bends down steps forward with the first movement, and takes the foot back when they are almost upright. */
export const goalOf = (pickUp: PickUp): Vec3 => (1 - liftedAt(pickUp) < ALMOST_UPRIGHT ? bendAt(pickUp) : pickUp.bend)
export const reachAt = (pickUp: PickUp, ago = 0): Reach => ({ hand: reachedAt(pickUp, ago), body: bentAt(pickUp, ago) })

/** From now on a thing moves with the hand. */
export const fasten = (world: PhysicsWorld, item: Item): void => {
  item.body.setBodyType(RAPIER.RigidBodyType.KinematicPositionBased, true)
  world.setItemCollisions(item, false)
}

/** One step further. A thing stays where it lies until the hands have closed around it. */
export const carryOn = (world: PhysicsWorld, before: PickUp, view: View, dt: number): PickUp => {
  const { item, grasp, reaching } = before
  const at = poseOf(item)
  const start = before.from?.(view, view) ?? at
  const jumped = length(sub(start.position, view.eye)) > FAR.jumped
  const time = jumped ? reaching + before.lifting : before.time + dt
  if (!before.from) {
    const bend = moveToward(before.bend, bendFor(world, view, grasp, at), GOES_AFTER * dt)
    // Almost there: the last bit has to wait until the thing is within reach.
    if (!jumped && (time < reaching || !getThere(view, bend, onThing(grasp(0), at)))) {
      return { ...before, time: Math.min(time, reaching * ALMOST_THERE), waited: before.waited + (time < reaching ? 0 : dt), bend }
    }
    fasten(world, item)
    return { ...before, time, lifting: jumped ? before.lifting : secondsToLift(item, bend), from: inHands(view, start, 0), bend }
  }
  // For something in the backpack or in the hand nobody bends: it goes with the player anyway.
  return before.bend === NOT_BENT ? { ...before, time }
    : { ...before, time, from: inHands(view, start, smoothstep(0, TAKEN_ALONG, time - reaching)), bend: bendFor(world, view, grasp, start) }
}

/** Puts a thing where the hands are now, on its way to `to`. What still lies on the ground stays there. */
export const placeOn = (pickUp: PickUp, to: BonePose, upright: View, bent: View): PickUp => {
  if (!pickUp.from) return pickUp
  const [start, lifted, { body }] = [pickUp.from(upright, bent), liftedAt(pickUp), pickUp.item]
  const turns = quatNear(quatMultiply(quatInverse(start.rotation), to.rotation), pickUp.turns)
  body.setNextKinematicTranslation(lerp3(start.position, to.position, lifted))
  body.setNextKinematicRotation(quatMultiply(start.rotation, quatLerp(NOT_TURNED, turns, lifted)))
  return { ...pickUp, turns }
}
