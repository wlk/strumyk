import { vec3, type Vec3 } from '../core/math'
import { FILTER, type PhysicsWorld } from '../physics/physicsWorld'
import type { Footing } from './foothold'
import { aheadOf } from './head'

/** A foot finds ground this far above and below the feet of the player, metres. */
const STEP = { up: 0.36, down: 0.5 } as const
/** From the eyes down to the hands, and how far ahead they need room, metres. */
const HANDS = { below: 0.28, ahead: 0.75 } as const
const DOWN = vec3(0, -1, 0)

/** What a foot can stand on around the player. */
export const footingAround = (physics: PhysicsWorld, feet: Vec3): Footing => (x, z) => {
  const hit = physics.castRay(vec3(x, feet.y + STEP.up, z), DOWN, STEP.up + STEP.down, FILTER.boots)
  // A ray that begins inside a trunk, a rock or a high step hits at once: there is no place for a foot.
  return hit && hit.distance > 0 ? hit.point.y : null
}

/** Free way ahead of the chest, metres, no more than arms need. `level`: the eyes with the head held level. */
export const roomAhead = (physics: PhysicsWorld, level: Vec3, yaw: number): number =>
  physics.castRay(vec3(level.x, level.y - HANDS.below, level.z), aheadOf(yaw), HANDS.ahead, FILTER.solid)?.distance ?? HANDS.ahead
