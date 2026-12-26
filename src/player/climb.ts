import RAPIER from '@dimforge/rapier3d-compat'
import { clamp01, lerp, smoothstep, vec3, type Vec3 } from '../core/math'
import { FILTER, type PhysicsWorld } from '../physics/physicsWorld'

export const CLIMB = {
  /** Lower things are simply stepped on, metres. */
  lowest: 0.12,
  /** Up to here walking on is enough. */
  walking: 0.85,
  /** Up to here with the jump key. */
  highest: 1.35,
} as const

/** Where to look for the top of a trunk, metres ahead of the player's middle. */
const PROBES = [0.34, 0.46, 0.58, 0.7] as const
/** Parts of the way forward where the body has to fit; closer together than it is wide. */
const PATH = [0, 1 / 3, 2 / 3, 1] as const
const DOWN = vec3(0, -1, 0)
const LEVEL = { x: 0, y: 0, z: 0, w: 1 }

export interface Body { readonly radius: number; readonly half: number }

/** Finds the top of a trunk right ahead, with room to stand on it. Returns the place for the feet. */
export const findTrunkTop = (world: PhysicsWorld, feet: Vec3, yaw: number, reach: number, body: Body): Vec3 | null => {
  const [dx, dz] = [-Math.sin(yaw), -Math.cos(yaw)]
  let best: Vec3 | null = null
  for (const ahead of PROBES) {
    const from = vec3(feet.x + dx * ahead, feet.y + reach + 0.02, feet.z + dz * ahead)
    const hit = world.castRay(from, DOWN, reach + 0.02 - CLIMB.lowest, FILTER.walk)
    if (!hit) continue
    // A ray that starts inside something hits at once: too high. Nobody climbs through that, or through
    // a tree or a stone, to a trunk behind it.
    if (hit.owner.type !== 'wood' || hit.distance < 0.015) break
    if (!best || hit.point.y > best.y) best = hit.point
  }
  return best && isFree(world, feet, best, body) ? best : null
}

/** Whether nothing is in the way at the height of the trunk, from above the player to the place on top. */
const isFree = (world: PhysicsWorld, from: Vec3, to: Vec3, body: Body): boolean => {
  const fits = roomFor(world, body)
  return PATH.every((t) => fits(vec3(lerp(from.x, to.x, t), to.y, lerp(from.z, to.z, t))))
}

/** Tells whether the body has room with its feet at a place. */
export const roomFor = (world: PhysicsWorld, { radius, half }: Body): ((feet: Vec3) => boolean) => {
  // A slimmer body, lifted off the ground: touching is no obstacle. Its top is as high as that of the real one.
  const shape = new RAPIER.Capsule(half - 0.025, radius - 0.05)
  const middle = radius + half + 0.085
  return ({ x, y, z }) => world.rapier.intersectionWithShape(vec3(x, y + middle, z), LEVEL, shape, undefined, FILTER.walk) === null
}

/** One climb: up first, then forward. */
export interface Climb { readonly from: Vec3; readonly to: Vec3; readonly seconds: number; readonly time: number }

export const startClimb = (from: Vec3, to: Vec3): Climb => ({ from, to, time: 0, seconds: 0.28 + (to.y - from.y) * 0.5 })

export const climbPosition = ({ from, to, seconds, time }: Climb): Vec3 => {
  const t = clamp01(time / seconds)
  const [up, along] = [smoothstep(0, 0.85, t), smoothstep(0.3, 1, t)]
  return vec3(lerp(from.x, to.x, along), lerp(from.y, to.y, up), lerp(from.z, to.z, along))
}
