import { add, ease, length, lerp3, minimumJerk, moveToward, vec3, type Vec3 } from '../core/math'
import type { Item, PhysicsWorld } from '../physics/physicsWorld'
import { poseOf } from '../physics/touching'
import type { WoodShape } from '../world/itemShapes'
import type { View } from './hands'
import { ALMOST_UPRIGHT, GOES_AFTER } from './pickUp'
import { beginLift, beginPull, gripsOnWood, isTorn, leftToLift, pullAlong, turnedPull, type Pull } from './pulling'
import { bendTo, withRoom } from './stoop'

const NOT_BENT = vec3(0, 0, 0)
/**
 * Until the hands have closed around the wood, seconds, and more of them for every metre that the body bends. The last one is for
 * a hand that takes hold of it once more, the other way round.
 */
const GRAB = { least: 0.3, perMetre: 0.3, again: 0.3 } as const
/** Hands that have just taken wood in another way keep it like that for so long, seconds, unless it is on the wrong side of the body. */
const KEEPS = 0.8
/** How fast a bent body follows the wood, per second. */
const FOLLOWING = 14

/** Wood in both hands, or on its way there. */
export interface Dragging {
  readonly pull: Pull
  /** Seconds since the hands reach out for it, and how long that takes. `again`: they turn around on it, and the body is down there already. */
  readonly time: number
  readonly reaching: number
  readonly again: boolean
  readonly bend: Vec3
  /** What the feet stand for: how far the body will be bent, and until it is almost upright again. */
  readonly goal: Vec3
  /** From the moment when the hands closed around it: how far it had to come up, and seconds since then. */
  readonly lift: { readonly whole: Vec3; readonly seconds: number } | null
  /** What it is like for the balance of the body: kilograms in front of it. */
  readonly pulled: number
}

export const beginDragging = (item: Item, shape: WoodShape, point: Vec3, view: View): Dragging =>
  ({ pull: beginPull(item, shape, point, view), time: 0, reaching: 0, again: false, bend: NOT_BENT, goal: NOT_BENT, lift: null, pulled: 0 })

export interface Drag {
  readonly view: View
  /** The shoulders are turned to the left by this, radians. */
  readonly twist: number
  /** Speed of the player, m/s. */
  readonly moving: Vec3
  /** The hands have to finish something else first. */
  readonly isWaiting: boolean
}

/** One step further. Null when the wood was torn out of the hands. */
export const dragOn = (world: PhysicsWorld, item: Item, dragged: Dragging, { view, twist, moving, isWaiting }: Drag, dt: number): Dragging | null => {
  const at = poseOf(item)
  // The arms come from where the body is, or will be in a moment.
  const bentBy = (shift: Vec3): View => ({ eye: add(view.eye, shift), direction: view.direction })
  const pull = turnedPull(dragged.pull, item, view, dragged.lift && { view: bentBy(dragged.bend), twist, isSettled: !dragged.again || dragged.time > KEEPS }, dt)
  if (isTorn(world, item, pull, view)) return null
  // Hands turn around one after the other: the wood does not fall. Those that are still on their way just take it differently.
  const before = pull.thumbs === dragged.pull.thumbs || !dragged.lift ? dragged : { ...dragged, time: 0, reaching: GRAB.again, again: true }
  const wanted = (now: View): Vec3 => withRoom(world, view.eye, bendTo(view, gripsOnWood(pull, at, now, twist)))
  const first = before.reaching ? null : wanted(view)
  const reaching = before.reaching || GRAB.least + GRAB.perMetre * length(first ?? NOT_BENT)
  const time = before.time + (isWaiting ? 0 : dt)
  const going = !before.again && time < reaching
  const whole = wanted(bentBy(first ?? before.bend))
  const bend = going && !first ? moveToward(before.goal, whole, GOES_AFTER * dt) : whole
  const lift = before.lift ? { ...before.lift, seconds: before.lift.seconds + dt } : going ? null : { whole: beginLift(world, item, pull, view), seconds: 0 }
  const left = lift ? leftToLift(lift.seconds) : 0
  return {
    ...before, pull, time, reaching, lift, bend: going ? lerp3(NOT_BENT, bend, minimumJerk(time / reaching)) : lerp3(before.bend, bend, ease(FOLLOWING, dt)),
    goal: left > ALMOST_UPRIGHT ? before.goal : bend,
    pulled: lift ? pullAlong(world, item, pull, view, moving, lerp3(NOT_BENT, lift.whole, left), dt) : 0,
  }
}
