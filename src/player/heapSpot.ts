import RAPIER from '@dimforge/rapier3d-compat'
import { add, length, scale, sub, vec3, type Vec3 } from '../core/math'
import { FILTER, type PhysicsWorld, type Segment } from '../physics/physicsWorld'
import type { View } from './hands'

/** Room that a small heap of stones takes, metres: from its middle to its rim, and above the ground. */
export const HEAP = { radius: 0.5, height: 0.55 } as const
/** The place where the player looks counts up to this distance. Whoever looks further away, or at the sky, gets the heap so far ahead. Metres. */
const AIM = { furthest: 7, ahead: 2.6 } as const
/** What is steeper than this has a foot, and the heap lies there: the upward part of its normal. It is looked for so far in front of it, and so deep, metres. */
const WALL = { normal: 0.6, before: 0.3, deep: 12 } as const
/** Without room there, the closest place around it is taken: in rings so far from each other, metres, and in so many directions. */
const AROUND = { apart: 0.25, rings: 10, ways: 12 } as const
/** The ground is felt with a ball that is let down from above: it does not fall between two planks. In the middle and at so many places around it. Metres. */
const FEELING = { ball: 0.09, above: 1, deep: 3.2, places: 8, out: 0.42 } as const
/**
 * On steeper ground than this the stones roll away, rise per run. `good` is looked for everywhere around before `fair` will do. A hollow holds
 * them all the better, but not a hump: its top may be so much higher than the ground around it, metres. Decks and floors are level altogether,
 * and the back of a trunk is not.
 */
const SLOPE = { good: 0.16, fair: 0.28 } as const
const UNEVEN = { floor: 0.06, ground: 0.45, hump: 0.07 } as const
/** The shape that has to be free begins this high above the ground, metres: grass and roots do not count. */
const CLEARANCE = 0.1
/** Everybody looks past stems and twigs that are thinner than this, metres from their middle. */
const THIN = 0.07
/** What hides less than this of the way to the heap is the ground that rises before it, metres. */
const HIDDEN = 0.6

const isThin = ({ radius }: Segment): boolean => radius < THIN
const DOWN = vec3(0, -1, 0)
const UPRIGHT = { x: 0, y: 0, z: 0, w: 1 } as const

/** Where the player looks, at the height of the ground there. Null over an abyss. */
const aimed = (world: PhysicsWorld, { eye, direction }: View): Vec3 | null => {
  const hit = world.castRay(eye, direction, AIM.furthest, FILTER.world, isThin)
  if (hit && hit.normal.y > WALL.normal) return hit.point
  const level = Math.max(1e-3, Math.hypot(direction.x, direction.z))
  const before = hit ? sub(hit.point, scale(direction, WALL.before)) : vec3(eye.x + (direction.x / level) * AIM.ahead, eye.y, eye.z + (direction.z / level) * AIM.ahead)
  return world.castRay(before, DOWN, WALL.deep, FILTER.world, isThin)?.point ?? null
}

interface Felt { readonly y: number; readonly on: 'floor' | 'ground' | 'thing' }
const feel = (world: PhysicsWorld, x: number, z: number, from: number, ball: RAPIER.Ball): Felt | null => {
  const hit = world.rapier.castShape(vec3(x, from, z), UPRIGHT, DOWN, ball, 0, FEELING.deep, true, undefined, FILTER.world)
  if (!hit || hit.time_of_impact === 0) return null
  const { type } = world.ownerOf(hit.collider.handle)
  return { y: from - hit.time_of_impact - FEELING.ball, on: type === 'ground' ? 'ground' : type === 'item' || type === 'mud' ? 'thing' : 'floor' }
}

interface Bed { readonly y: number; /** Rise per run. */ readonly slope: number }
/** The ground under a heap, or null if stones would not stay on it, however it slopes. */
const bedAt = (world: PhysicsWorld, x: number, z: number, from: number, ball: RAPIER.Ball): Bed | null => {
  const middle = feel(world, x, z, from, ball)
  if (!middle || middle.on === 'thing') return null
  let [low, high, sum, riseX, riseZ] = [middle.y, middle.y, 0, 0, 0]
  for (let n = 0; n < FEELING.places; n++) {
    const way = (n / FEELING.places) * 2 * Math.PI
    const felt = feel(world, x + Math.cos(way) * FEELING.out, z + Math.sin(way) * FEELING.out, from, ball)
    if (felt?.on !== middle.on) return null
    ;[low, high, sum] = [Math.min(low, felt.y), Math.max(high, felt.y), sum + felt.y]
    if (high - low > UNEVEN[middle.on]) return null
    riseX += felt.y * Math.cos(way)
    riseZ += felt.y * Math.sin(way)
  }
  if (middle.y - sum / FEELING.places > UNEVEN.hump) return null
  return { y: middle.y, slope: (Math.hypot(riseX, riseZ) * 2) / (FEELING.places * FEELING.out) }
}

const isFree = (world: PhysicsWorld, { x, y, z }: Vec3, room: RAPIER.Shape): boolean =>
  world.rapier.intersectionWithShape(vec3(x, y + CLEARANCE + HEAP.height / 2, z), UPRIGHT, room, undefined, FILTER.world, undefined, undefined,
    ({ handle }) => world.ownerOf(handle).type !== 'ground') === null

const isSeen = (world: PhysicsWorld, eye: Vec3, spot: Vec3): boolean => {
  const way = sub(add(spot, vec3(0, HEAP.height / 2, 0)), eye)
  const far = length(way)
  return far < HIDDEN || world.castRay(eye, scale(way, 1 / far), far - HIDDEN, FILTER.solid, isThin) === null
}

/**
 * Where a heap of stones may lie: where the player looks, or the closest place around that which is level, free and in view.
 * `allows` knows what the engine does not: deep water, walls of rock, the end of the forest, and who stands where.
 */
export const findHeapSpot = (world: PhysicsWorld, view: View, allows: (x: number, z: number) => boolean): Vec3 | null => {
  const aim = aimed(world, view)
  if (!aim) return null
  const [ball, room] = [new RAPIER.Ball(FEELING.ball), new RAPIER.Cylinder(HEAP.height / 2, HEAP.radius)]
  let fair: Vec3 | null = null
  for (let ring = 0; ring <= AROUND.rings; ring++) {
    for (let n = 0; n < (ring === 0 ? 1 : AROUND.ways); n++) {
      const way = (n / AROUND.ways) * 2 * Math.PI
      const [x, z] = [aim.x + Math.cos(way) * ring * AROUND.apart, aim.z + Math.sin(way) * ring * AROUND.apart]
      const bed = allows(x, z) ? bedAt(world, x, z, aim.y + FEELING.above, ball) : null
      if (!bed || bed.slope > (fair ? SLOPE.good : SLOPE.fair)) continue
      const spot = vec3(x, bed.y, z)
      if (!isFree(world, spot, room) || !isSeen(world, view.eye, spot)) continue
      if (bed.slope <= SLOPE.good) return spot
      fair = spot
    }
  }
  return fair
}
