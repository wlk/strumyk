import { add, cross, dot, normalize, scale, sub, vec3, type Vec3 } from '../core/math'
import type { Item } from '../physics/physicsWorld'

/**
 * What a boot does to a loose thing. `speed`: how fast it comes, m/s, and `leg`: what pushes behind it, kilograms, much more than the
 * boot weighs. No thing gets faster than `most`. In a film of somebody who kicks a piece of wood the boot stays on it for `seconds`:
 * the `first` part of the push comes at once, the rest meanwhile. The way leads up by `lift` for each metre ahead.
 */
export const PUSH = { speed: 7, leg: 5.5, most: 5.6, lift: 0.4, first: 0.5, seconds: 0.1 } as const

/** A push that is going on. */
export interface Push {
  readonly item: Item
  /** From the middle of the thing to where the boot is, metres. */
  readonly arm: Vec3
  /** All of it, kg m/s. */
  readonly impulse: Vec3
  /** The part that is still to come, 0..1. */
  readonly left: number
  /** Speed of the boot with the thing on it, compared with one that meets nothing. */
  readonly goesOn: number
}

/** How easily the thing gives way to a push there, in this direction, 1/kg: one that is hit at its end turns away, and seems lighter. */
const yielding = ({ body, mass }: Item, arm: Vec3, way: Vec3): number => {
  const { m11, m12, m13, m22, m23, m33 } = body.effectiveWorldInvInertia()
  const { x, y, z } = cross(arm, way)
  const turn = vec3(m11 * x + m12 * y + m13 * z, m12 * x + m22 * y + m23 * z, m13 * x + m23 * y + m33 * z)
  return 1 / mass + dot(way, cross(turn, arm))
}

/** The push that a boot gives to something at this point, for somebody who looks in this direction. */
export const pushOf = (item: Item, position: Vec3, direction: Vec3): Push => {
  const way = normalize(add(normalize(vec3(direction.x, 0, direction.z)), vec3(0, PUSH.lift, 0)))
  // The toes get below the edge: they push the middle ahead and lift the near side, so the thing rolls over and does not only slide.
  const arm = { ...sub(position, item.body.worldCom()), y: 0 }
  const gives = yielding(item, arm, way)
  // Boot and thing go on together, like two things that stick to each other.
  const speed = Math.min(PUSH.most, (PUSH.speed * PUSH.leg * gives) / (1 + PUSH.leg * gives))
  return { item, arm, impulse: scale(way, speed / gives), left: 1, goesOn: speed / PUSH.speed }
}

/** Gives this part of the push to the thing. Returns what is left, or null when it is over. */
const given = (push: Push, share: number): Push | null => {
  const { item: { body }, arm, impulse, left } = push
  const now = Math.min(left, share)
  body.applyImpulseAtPoint(scale(impulse, now), add(body.worldCom(), arm), true)
  return left - now > 1e-6 ? { ...push, left: left - now } : null
}
export const begin = (push: Push): Push | null => given(push, PUSH.first)
/** The boot is still on it, unless the thing was packed or picked up. */
export const goOn = (push: Push, dt: number): Push | null =>
  (push.item.body.isEnabled() && push.item.body.isDynamic() ? given(push, ((1 - PUSH.first) * dt) / PUSH.seconds) : null)
