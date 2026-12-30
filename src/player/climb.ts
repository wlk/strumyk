import RAPIER from '@dimforge/rapier3d-compat'
import { lerp, vec3, type Vec3 } from '../core/math'
import { FILTER, type Owner, type PhysicsWorld, type RayHit } from '../physics/physicsWorld'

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
/** The round end of the body gets stuck on thin trunks, right above them. After so many seconds without getting on they are climbed as well. */
export const STUCK = { seconds: 0.15, lowest: 0.06, probes: [0.22, ...PROBES] } as const
/** Parts of the way forward where the body has to fit; closer together than it is wide. */
const PATH = [0, 1 / 3, 2 / 3, 1] as const
const DOWN = vec3(0, -1, 0)
const LEVEL = { x: 0, y: 0, z: 0, w: 1 }

export interface Body { readonly radius: number; readonly half: number }

/**
 * What somebody gets onto: a trunk, or a loose stone that is too thick for the boots alone. No leg pushes one of those out of the way,
 * and against its round side the body stood still for a second or two before it got up by itself. The same goes for a log that has turned
 * out to be `firm`. `height`: of its top above the feet, metres. A stone that is higher than a walker gets is not climbed at all: the hint
 * for the jump key speaks of a trunk.
 */
const isClimbed = (world: PhysicsWorld, owner: Owner, height: number, firm?: ReadonlySet<number>): boolean =>
  owner.type === 'wood' || (owner.type === 'item' && height <= CLIMB.walking && (world.items.get(owner.id)?.kind === 'rock' || firm?.has(owner.id) === true))

const isSameThing = (a: Owner, b: Owner): boolean => a.type === 'item' && b.type === 'item' && a.id === b.id

/** Finds the top of a trunk or of a stone right ahead, with room to stand on it: `point` is the place for the feet. */
export const findTrunkTop = (
  world: PhysicsWorld, feet: Vec3, yaw: number, reach: number, body: Body, { isStuck = false, firm }: { readonly isStuck?: boolean; readonly firm?: ReadonlySet<number> } = {},
): RayHit | null => {
  const [dx, dz] = [-Math.sin(yaw), -Math.cos(yaw)]
  let best: RayHit | null = null
  const lowest = isStuck ? STUCK.lowest : CLIMB.lowest
  for (const ahead of isStuck ? STUCK.probes : PROBES) {
    const from = vec3(feet.x + dx * ahead, feet.y + reach + 0.02, feet.z + dz * ahead)
    const hit = world.castRay(from, DOWN, reach + 0.02 - lowest, FILTER.walk)
    // A ray that starts inside something hits at once: too high. Nobody climbs through that, or through
    // a tree or a stone, to a trunk behind it. Rising ground in front of a trunk is not in the way.
    const isInside = hit !== null && hit.distance < 0.015
    if (!hit || (hit.owner.type === 'ground' && !isInside)) continue
    if (!isClimbed(world, hit.owner, hit.point.y - feet.y, firm) || isInside) {
      // The round side of a stone whose top is too high is no place to stand.
      if (best && isSameThing(best.owner, hit.owner)) best = null
      break
    }
    if (!best || hit.point.y > best.point.y) best = hit
  }
  return best && isFree(world, feet, best.point, body) ? best : null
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
