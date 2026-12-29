import { add, clamp, distance, dot, length, lerp3, level, levelLength, normalize, scale, softMin, sub, vec3, type Vec3 } from '../core/math'
import { FILTER, type PhysicsWorld } from '../physics/physicsWorld'
import type { View } from './hands'
import { eyesAt, rightOf } from './head'
import { BODY, signOf, SIDES, type Side } from './skeleton'

/** The middle between the shoulders, seen from the eyes of a level head, metres. */
const CHEST = { below: 0.26, behind: 0.04 } as const
/**
 * An arm that takes hold of something is nearly straight: from the shoulder to the wrist, metres. Two arms reach less far to the
 * side. `slack`: what is only so much further away is within reach, too, because the shoulder goes along with the hand.
 */
const ARM = { one: 0.52, two: 0.5, slack: 0.12 } as const
/** Arms hang down to what lies on the ground instead of pointing straight at it: this much of the way to vertical. */
const HANGING = 0.4
/** The furthest that a body bends without falling over, with one foot put forward: along the ground and altogether, metres. */
const MOST = { level: 1.05, all: 1.4 } as const
/** What is left of a movement that was broken off adds to the next one, but never beyond this, metres: `soft` is where it begins to count. */
const UTMOST = { all: 1.5, soft: 0.2 } as const
/** From the wrist the hand reaches this much further, metres. */
const HAND = 0.1
/** Room that the head keeps to trunks and to the ground, metres. */
const HEAD = 0.22

export const yawOf = ({ direction }: View): number => Math.atan2(-direction.x, -direction.z)
/** Straight ahead, however far up or down somebody looks. */
export const levelAhead = ({ direction }: View): Vec3 => normalize(level(direction))

/** The eyes of the same player with the head held level: above the middle between the feet. */
export const levelEyes = (view: View): Vec3 => sub(view.eye, eyesAt(vec3(0, 0, 0), yawOf(view), Math.asin(clamp(view.direction.y, -1, 1))))

/**
 * The shoulders of a player who stands upright, or crouches, but does not bend toward anything. `twist`: turned to the left by
 * this, radians.
 */
export const shouldersOf = (view: View, twist = 0): Readonly<Record<Side | 'middle', Vec3>> => {
  const yaw = yawOf(view)
  const flat = vec3(-Math.sin(yaw), 0, -Math.cos(yaw))
  const middle = add(levelEyes(view), add(vec3(0, -CHEST.below, 0), scale(flat, -CHEST.behind)))
  const at = (side: Side): Vec3 => add(middle, scale(rightOf(yaw + twist), signOf(side) * BODY.shoulder.x))
  return { left: at('left'), right: at('right'), middle }
}

/** Whether hands get there without a step, or almost: `slack` metres further. */
export const canReach = (view: View, point: Vec3, slack = 0): boolean => {
  const way = sub(point, shouldersOf(view).middle)
  return length(way) < MOST.all + ARM.one + HAND + slack && levelLength(way) < MOST.level + ARM.one + slack
}

export type Places = Readonly<Record<Side, { readonly position: Vec3 } | null>>
/** How far the upper body has to move so that the hands get to their places: nothing at all for what is close. */
export const bendTo = (view: View, grips: Places): Vec3 => {
  const shoulders = shouldersOf(view)
  const used = SIDES.filter((side) => grips[side])
  if (!used.length) return vec3(0, 0, 0)
  const ways = used.map((side) => sub(grips[side]!.position, shoulders[side]))
  const way = scale(ways.reduce(add), 1 / ways.length)
  const [far, arm] = [length(way), used.length > 1 ? ARM.two : ARM.one]
  if (far <= arm) return vec3(0, 0, 0)
  // The further the body has to go, the more it moves above the thing.
  const straight = scale(way, 1 / far)
  const hanging = normalize(lerp3(straight, vec3(0, -1, 0), HANGING * Math.max(0, -straight.y) * Math.min(1, (far - arm) / arm)))
  const shift = sub(way, scale(hanging, arm))
  const most = Math.min(1, MOST.all / length(shift), MOST.level / Math.max(1e-6, levelLength(shift)))
  return scale(shift, most)
}

export const asFarAsPossible = (bend: Vec3): Vec3 => {
  const far = length(bend)
  return far < UTMOST.all - UTMOST.soft ? bend : scale(bend, softMin(far, UTMOST.all, UTMOST.soft) / far)
}

/** How far the head gets on this way, and the direction of the surface that stops it. */
const untilStopped = (world: PhysicsWorld, eye: Vec3, way: Vec3): { readonly free: Vec3; readonly normal: Vec3 | null } => {
  const far = length(way)
  const wall = far < 0.01 ? null : world.castRay(eye, scale(way, 1 / far), far + HEAD, FILTER.solid)
  return wall ? { free: scale(way, Math.max(0, wall.distance - HEAD) / far), normal: wall.normal } : { free: way, normal: null }
}
/** The head does not go through trunks, walls or the ground: whoever stands in front of a trunk goes down along it. */
export const withRoom = (world: PhysicsWorld, eye: Vec3, shift: Vec3): Vec3 => {
  const { free, normal } = untilStopped(world, eye, shift)
  if (!normal) return shift
  const rest = sub(shift, free)
  return add(free, untilStopped(world, add(eye, free), sub(rest, scale(normal, dot(rest, normal)))).free)
}

/** Whether the hands get to their places when the body is bent like this, with `spare` metres left. */
export const getThere = (view: View, bend: Vec3, grips: Places, spare = 0): boolean => {
  const shoulders = shouldersOf(view)
  return SIDES.every((side) => !grips[side] || distance(grips[side].position, add(shoulders[side], bend)) < ARM.one + ARM.slack - spare)
}
/** Whether a hand gets to this point, with everything that is in the way of the head. */
export const hasRoomFor = (world: PhysicsWorld, view: View, position: Vec3): boolean => {
  const { middle } = shouldersOf(view)
  const bend = withRoom(world, view.eye, bendTo(view, { left: null, right: { position } }))
  return distance(position, add(middle, bend)) < ARM.one + ARM.slack + BODY.shoulder.x
}

/** Two ways to bend at once, for example with a hand each: mostly the further one, without a jump between them. */
export const bothBends = (a: Vec3, b: Vec3): Vec3 => {
  const [u, v] = [dot(a, a), dot(b, b)]
  return u + v < 1e-8 ? add(a, b) : add(scale(a, u / (u + v)), scale(b, v / (u + v)))
}
