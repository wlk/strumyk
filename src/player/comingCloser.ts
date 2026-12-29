import { scale, sub, vec3, type Vec3 } from '../core/math'
import type { PhysicsWorld } from '../physics/physicsWorld'
import type { View } from './hands'
import { levelEyes } from './stoop'

/**
 * From where the feet are to a place for a thing, metres. From `beyond` on the hands do not get there well, and whoever crouches goes
 * until it is only `near`. Nobody goes to a place that is further away than `furthest`.
 */
const AWAY = { near: 1, beyond: 1.32, furthest: 3.8 } as const
/** How fast somebody goes there, m/s, and how they slow down over the last bit, 1/s. */
const PACE = { most: 1.05, slowing: 4, least: 0.25 } as const
/** Whoever has not come `closer` by so much for `patience` seconds is stopped by something, and so is whoever needs so `long`. Metres and seconds. */
const STOPPED = { closer: 0.04, patience: 0.5, long: 8 } as const
/** Whoever goes away again by so much does not want it any more, metres. */
const TURNED_AWAY = 0.35

/** On the way to a place where a thing is to be laid. */
export interface Coming {
  readonly to: Vec3
  /** The closest that the feet have been so far, metres, for how long they have not come any closer, and all the time so far, seconds. */
  readonly closest: number
  readonly waited: number
  readonly time: number
}
export type Came = 'there' | 'away'

const farFrom = (upright: View, { x, z }: Vec3): number => {
  const feet = levelEyes(upright)
  return Math.hypot(x - feet.x, z - feet.z)
}

/** Whether the feet have to go first. `bent`: what the player sees, bent as they are. Null if the hands get there, or if it is too far. */
export const beginComing = (world: PhysicsWorld, upright: View, { eye, direction }: View): Coming | null => {
  const to = world.castRay(eye, direction, AWAY.furthest * 2)?.point
  const away = to ? farFrom(upright, to) : Infinity
  return to && away > AWAY.beyond && away < AWAY.furthest ? { to, closest: away, waited: 0, time: 0 } : null
}

/** One step further: still on the way, or `there`, which is as close as they get, or `away` again. */
export const comeCloser = (before: Coming, upright: View, dt: number): Coming | Came => {
  const [away, time] = [farFrom(upright, before.to), before.time + dt]
  if (away > before.closest + TURNED_AWAY) return 'away'
  if (away < AWAY.near || time > STOPPED.long) return 'there'
  if (away < before.closest - STOPPED.closer) return { ...before, closest: away, waited: 0, time }
  // Whoever walks away is not stopped.
  const waited = before.waited + (away > before.closest + STOPPED.closer ? 0 : dt)
  return waited > STOPPED.patience ? 'there' : { ...before, waited, time }
}

/** Where the feet go, m/s. */
export const paceCloser = ({ to }: Coming, upright: View): Vec3 => {
  const way = { ...sub(to, levelEyes(upright)), y: 0 }
  const away = Math.hypot(way.x, way.z)
  const left = away - AWAY.near
  return left <= 0 ? vec3(0, 0, 0) : scale(way, Math.min(PACE.most, Math.max(PACE.least, left * PACE.slowing)) / away)
}
