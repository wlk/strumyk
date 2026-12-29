import RAPIER from '@dimforge/rapier3d-compat'
import { add, clamp, length, level, levelDistance, scale, sub, vec3, type Vec3 } from '../core/math'
import type { PhysicsWorld } from '../physics/physicsWorld'
import { aheadOf } from './head'
import { tiltAgainst } from './kickPose'
import type { Pushable } from './shoving'

/** Places along a sole that may touch a rock first, from its middle toward the toes, metres. */
const ALONG_SOLE = [-0.1, 0, 0.08, 0.14] as const
/** The middle of the sole is as high as the middle of the rock, but no lower and no higher than this above the ground, metres. On a boulder it is always as high as this. */
const HEIGHT = { least: 0.05, most: 0.24, boulder: 0.24 } as const
/** A rock is looked for so far ahead of the feet, metres. */
const FAR = 2.2
/** The boot steps on the edge of it, instead of only touching it, metres. */
const INTO = 0.006

/** A boulder that is no further from the feet than this can be reached with one more step, metres. */
const NEAR = 0.9
/** Closer than this the rock is under the body, metres: then the view says where ahead is. */
const UNDER = 1e-3

/** A boot pushes a rock away from the feet, wherever the eyes look: which way that is, along the ground. */
export const awayFrom = (feet: Vec3, rock: Pushable, yaw: number): Vec3 => {
  if (rock === 'boulder') return aheadOf(yaw)
  const way = level(sub(rock.body.worldCom(), feet))
  const far = length(way)
  return far < UNDER ? aheadOf(yaw) : scale(way, 1 / far)
}

/** How far something in front of a sole is, from a place on it, metres. */
type Room = (from: Vec3, ahead: Vec3) => number | null

const roomBefore = (world: PhysicsWorld, rock: Pushable): Room => (from, ahead) => {
  if (rock !== 'boulder') {
    const far = rock.body.collider(0).castRay(new RAPIER.Ray(from, ahead), FAR, true)
    return far >= 0 ? far : null
  }
  const hit = world.castRay(from, ahead, FAR)
  return hit?.owner.type === 'stone' ? hit.distance : null
}

/** Where the middle of a sole is that somebody sets against a rock, for feet that are here. `floor`: height of the ground there. Null if it does not meet the rock. */
export const soleOn = (world: PhysicsWorld, rock: Pushable, feet: Vec3, floor: number, ahead: Vec3): Vec3 | null => {
  const height = rock === 'boulder' ? HEIGHT.boulder : clamp(rock.body.worldCom().y - floor, HEIGHT.least, HEIGHT.most)
  const [middle, room] = [vec3(feet.x, floor + height, feet.z), roomBefore(world, rock)]
  const [level, up] = [Math.cos(tiltAgainst(height)), -Math.sin(tiltAgainst(height))]
  const rooms = ALONG_SOLE.flatMap((s) => room(add(middle, add(scale(ahead, s * level), vec3(0, s * up, 0))), ahead) ?? [])
  return rooms.length > 0 ? add(middle, scale(ahead, Math.min(...rooms) + INTO)) : null
}

/** Whether there is a boulder or a wall right ahead that is high enough for a sole. */
export const isBoulderAtBoot = (world: PhysicsWorld, feet: Vec3, yaw: number): boolean => {
  const sole = soleOn(world, 'boulder', feet, feet.y, aheadOf(yaw))
  return sole !== null && levelDistance(sole, feet) < NEAR
}
