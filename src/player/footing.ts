import { vec3, type Vec3 } from '../core/math'
import { FILTER, type PhysicsWorld } from '../physics/physicsWorld'
import type { Walk } from './gait'

/** A foot finds ground this far above and below the feet of the player, metres. */
const STEP = { up: 0.36, down: 0.5 } as const
const DOWN = vec3(0, -1, 0)

/** What a foot can stand on around the player. */
export const footingAround = (physics: PhysicsWorld, feet: Vec3): Walk['footing'] => (x, z) => {
  // A ray that begins inside a trunk or a rock hits at once: there is no place for a foot.
  const hit = physics.castRay(vec3(x, feet.y + STEP.up, z), DOWN, STEP.up + STEP.down, FILTER.walk)
  return hit && hit.distance > 0 ? hit.point.y : null
}
