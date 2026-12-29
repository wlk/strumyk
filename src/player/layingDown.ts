import { add, clamp, clamp01, length, lerp3, minimumJerk, normalize, quatBetween, quatFromUp, quatFromYaw, quatInverse, quatMix, quatMultiply, rotate, scale, sub, turnedToward, vec3, type Quat, type Vec3 } from '../core/math'
import type { Item, PhysicsWorld, Touch } from '../physics/physicsWorld'
import { lumpOf } from '../world/shapes'
import { lyingHeight, restingTurn } from './atRest'
import { carriedBy } from './carrying'
import { graspOf, onThing, type Grasp } from './grasp'
import type { View } from './hands'
import { aheadOf } from './head'
import { FACING_UP, sizeOf, type InHand } from './launch'
import { bendFor, secondsToLift, type PickUp } from './pickUp'
import type { Reach } from './reach'
import type { BonePose } from './skeleton'
import { getThere, levelEyes, yawOf } from './stoop'

const UP = vec3(0, 1, 0)
/** How far the player sees a place to lay something, metres. What is further away than the hands get is laid down on the way there. */
const SIGHT = 30
/**
 * How far from the feet things are laid: `room` for the own body, `most` for the arms of somebody who bends down. Where the hands do
 * not get to, the next try is `nearer`. Metres.
 */
const FROM_FEET = { room: 0.28, most: 1.4, nearer: 0.1 } as const
/** Looking for a place where a thing fits: so much further up, or away from a wall, with every try. It is let down no deeper than `deep`. Metres. */
const FITTING = { tries: 8, further: 0.07, deep: 1.5 } as const
/**
 * On top of something else a thing falls off that is not balanced: 0 if it touches that right below its middle and on level ground, 1 if it
 * does so at its rim, or on a slope of `steep`, the sine of its angle. Beyond `firm` a better place is looked for, `further` with each try, metres.
 */
const BALANCE = { firm: 0.3, enough: 0.1, steep: 0.9, tries: 9, further: 0.03 } as const
/**
 * On the ground, right beside a stone or a root, there may be no room: then a thing would lie on the round side of that and roll off.
 * That is so if it is `higher` than it lies on the ground, and more on a slope, `uphill`. Then it goes to the closest place around that
 * has room. Metres.
 */
const BESIDE = { higher: 0.04, uphill: 0.6, ways: 12, further: [0.05, 0.1, 0.15, 0.2, 0.25, 0.3] } as const
/** Between a thing and what it is laid on, metres: the engine would push apart what touches. */
const GAP = 0.002
/** A thing is laid flat onto a slope, but no steeper than this, radians. */
const MOST_TILT = 0.6
/** The speed that a thing had in the hands is gone after so many seconds. */
const COASTING = 0.2
/** The hands stay on it for a moment before they open, seconds. */
const RESTING = 0.08

interface Spot { readonly point: Vec3; readonly normal: Vec3; readonly isGround: boolean }
/** Where a thing will lie, how the hands hold it there, and how far the body bends for that. */
interface Goal { readonly to: BonePose; readonly grasp: Grasp; readonly bend: Vec3 }

/** A thing on its way from the hands to the place where it will lie: a pick-up the other way round. */
export interface Laying extends Goal {
  readonly item: Item
  readonly hands: PickUp['hands']
  /** Where it began, seen by the same player standing upright. */
  readonly from: InHand
  /** How far it had been lifted then, 0..1. */
  readonly lifted: number
  readonly seconds: number
  readonly time: number
}

/** The places where a thing could lie, the best one first: where the player looks, or else as close to that as the hands may get. */
const spotsFor = (world: PhysicsWorld, item: Item, upright: View, { eye, direction }: View): readonly (() => Spot | null)[] => {
  const feet = levelEyes(upright)
  const seen = (from: Vec3, along: Vec3): (Spot & { readonly distance: number }) | null => {
    const found = world.castRay(from, along, SIGHT)
    return found && { ...found, isGround: found.owner.type === 'ground' }
  }
  const hit = seen(eye, direction)
  const way = sub(hit?.point ?? add(eye, scale(direction, SIGHT)), feet)
  const far = Math.hypot(way.x, way.z)
  const nearest = FROM_FEET.room + sizeOf(item)
  // Nobody can lay anything where they stand themselves.
  const out = far < nearest ? aheadOf(yawOf(upright)) : vec3(way.x / far, 0, way.z / far)
  const [level, furthest] = [Math.hypot(direction.x, direction.z), clamp(far, nearest, FROM_FEET.most)]
  /** What lies below the line of sight at this distance: along that line nothing is in the way. */
  const below = (distance: number): Spot | null => {
    const at = add(feet, scale(out, distance))
    const along = clamp(Math.hypot(at.x - eye.x, at.z - eye.z) / Math.max(level, 1e-3), 0, hit?.distance ?? SIGHT)
    return seen(vec3(at.x, distance > far ? eye.y : eye.y + direction.y * along, at.z), scale(UP, -1))
  }
  const tries = Math.floor((furthest - nearest) / FROM_FEET.nearer) + 1
  return [...(hit && furthest === far ? [() => hit] : []), ...Array.from({ length: tries }, (_, n) => () => below(furthest - n * FROM_FEET.nearer))]
}

/** How a thing is turned when it lies on level ground: a stone as it would come to rest from the way it is held, a stick on its whole length. */
const lyingTurn = (item: Item, turn: Quat, view: View): Quat => {
  const held = quatMultiply(quatFromYaw(yawOf(view)), turn)
  if (lumpOf(item.shape)) return restingTurn(item, held)
  const along = rotate(held, vec3(1, 0, 0))
  return quatMultiply(quatBetween(along, normalize(vec3(along.x, 0, along.z))), held)
}

/** How a thing lies somewhere, and the way to where it would lie better: 0 for one that is balanced, see `BALANCE`. */
interface Rest { readonly at: BonePose; readonly off: Vec3 }
const offOf = (item: Item, { x, z }: Vec3, { point, normal }: Touch): Vec3 =>
  sub(scale(vec3(point.x - x, 0, point.z - z), 1 / sizeOf(item)), scale(vec3(normal.x, 0, normal.z), 1 / BALANCE.steep))
/** Let down from right above a point, or from beside it, `away` from the surface there. Null if there is no room. */
const letDown = (world: PhysicsWorld, item: Item, point: Vec3, away: Vec3, rotation: Quat): Rest | null => {
  const down = vec3(0, -FITTING.deep, 0)
  for (let n = 0; n < FITTING.tries; n++) {
    const position = add(point, scale(away, sizeOf(item) + GAP + n * FITTING.further))
    const touch = world.firstTouch(item, { position, rotation }, down)
    if (!touch) return null
    if (touch.share > 0) return { at: { position: add(position, add(scale(down, touch.share), vec3(0, GAP, 0))), rotation }, off: offOf(item, position, touch) }
  }
  return null
}

/** Along the ground, or null for something that is not steep in any direction. */
const awayFrom = ({ x, z }: Vec3): Vec3 | null => {
  const flat = Math.hypot(x, z)
  return flat > 1e-3 ? vec3(x / flat, 0, z / flat) : null
}
/** The place on top of what is below a point where a thing is balanced best, or null if it is nowhere. */
const onTopOf = (world: PhysicsWorld, item: Item, point: Vec3, turn: Quat): Rest | null => {
  let [at, best]: [Vec3, Rest | null] = [point, null]
  for (let n = 0; n < BALANCE.tries; n++) {
    const rest = letDown(world, item, at, UP, turn)
    if (rest && length(rest.off) < (best ? length(best.off) : BALANCE.firm)) best = rest
    const better = rest && awayFrom(rest.off)
    if (!better || length(rest.off) < BALANCE.enough) break
    at = add(at, scale(better, BALANCE.further))
  }
  return best
}

/** Whether a thing that is laid `away` metres from a spot on the ground lies on the ground there, and not on something else. */
const isOnGround = (item: Item, { at }: Rest, spot: Vec3, away: number): boolean =>
  at.position.y - spot.y < (lyingHeight(item, at.rotation) ?? sizeOf(item)) + BESIDE.higher + away * BESIDE.uphill
/** The closest place around a spot on the ground where a thing has room, or null if there is none. */
const besideIt = (world: PhysicsWorld, item: Item, spot: Vec3, rotation: Quat): Rest | null => {
  for (const away of BESIDE.further) {
    for (let n = 0; n < BESIDE.ways; n++) {
      const way = (n / BESIDE.ways) * 2 * Math.PI
      const rest = letDown(world, item, add(spot, vec3(Math.cos(way) * away, 0, Math.sin(way) * away)), UP, rotation)
      if (rest && isOnGround(item, rest, spot, away)) return rest
    }
  }
  return null
}

/** Where a thing comes to lie that is laid onto a spot, or beside it if that is a wall. From the round side of a stone it would slip: there it goes on top. */
const restOn = (world: PhysicsWorld, item: Item, { point, normal, isGround }: Spot, turn: Quat): BonePose | null => {
  const isLevel = normal.y > FACING_UP
  const rotation = isLevel ? quatMultiply(quatFromUp(turnedToward(UP, normal, MOST_TILT)), turn) : turn
  const there = letDown(world, item, point, isLevel ? UP : awayFrom(normal) ?? UP, rotation)
  const isFirm = there !== null && length(there.off) < BALANCE.firm
  if (isGround) return (there && !isFirm && !isOnGround(item, there, point, 0) ? besideIt(world, item, point, rotation) ?? there : there)?.at ?? null
  return (isFirm ? there : onTopOf(world, item, point, turn) ?? there)?.at ?? null
}

/** The hands of somebody who lays a stone down are where they were when they took it. A stick they turn, from the way it is carried to the way it lies. */
const graspFor = ({ item, grasp, hands, turn }: PickUp, { position, rotation }: BonePose, view: View): Grasp => {
  if (lumpOf(item.shape)) return grasp
  const back = quatInverse(quatFromYaw(yawOf(view)))
  return graspOf(item, { lain: quatMultiply(back, rotation), held: turn, reach: rotate(back, normalize(sub(position, view.eye))), hands, ...carriedBy(item, hands) })
}

/**
 * Lay a thing down where the player looks, instead of letting it fall. `now`: where the hands have it, `bent`: what the player saw,
 * bent as they were, when they asked for it. Null if there is no place for it within reach.
 */
export const beginLaying = (world: PhysicsWorld, held: PickUp, now: Pick<Laying, 'from' | 'lifted'>, upright: View, bent: View): Laying | null => {
  const { item, hands } = held
  const turn = lyingTurn(item, held.turn, upright)
  for (const spotAt of spotsFor(world, item, upright, bent)) {
    const spot = spotAt()
    const to = spot && restOn(world, item, spot, turn)
    if (!to) continue
    const grasp = graspFor(held, to, upright)
    const bend = bendFor(world, upright, grasp, to)
    if (getThere(upright, bend, onThing(grasp(0), to))) return { ...now, item, hands, to, grasp, bend, time: 0, seconds: secondsToLift(item, bend) }
  }
  return null
}

const doneAt = ({ time, seconds }: Laying, ago = 0): number => clamp01((time - ago) / seconds)
/** How far the thing is still lifted, 0..1. `ago` seconds earlier. */
export const stillLifted = (laying: Laying, ago = 0): number => laying.lifted * (1 - minimumJerk(doneAt(laying, ago)))
/** How far the body is bent: down with the thing. */
export const bendToLay = (laying: Laying): Vec3 => scale(laying.bend, 1 - stillLifted(laying))
export const reachToLay = (laying: Laying, ago = 0): Reach => ({ hand: 1, body: 1 - stillLifted(laying, ago) })
export const isLaid = ({ time, seconds }: Laying): boolean => time >= seconds + RESTING

/** One step further. Null for a player who has gone away from the place, or turned away: then the hands open where they are. */
export const layOn = (world: PhysicsWorld, before: Laying, upright: View, dt: number): Laying | null => {
  const { grasp, to } = before
  const bend = bendFor(world, upright, grasp, to)
  return getThere(upright, bend, onThing(grasp(0), to)) ? { ...before, bend, time: before.time + dt } : null
}

/** Where the thing is now. It goes on with the speed that it had in the hands, and arrives without any. */
export const laidAt = (laying: Laying, upright: View): BonePose => {
  const { from, to, time } = laying
  const done = doneAt(laying)
  if (done >= 1) return to
  const [yaw, share] = [quatFromYaw(yawOf(upright)), minimumJerk(done)]
  const coasted = time * (1 - clamp01(time / COASTING)) ** 2
  const start = add(upright.eye, rotate(yaw, add(from.position, scale(from.speed, coasted))))
  return { position: lerp3(start, to.position, share), rotation: quatMix(quatMultiply(yaw, from.rotation), to.rotation, share) }
}
