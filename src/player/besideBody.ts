import { add, clamp, clamp01, dot, rotate, scale, smoothstep, sub, vec3, type Vec3 } from '../core/math'
import type { Item } from '../physics/physicsWorld'
import type { WoodShape } from '../world/itemShapes'

/** Room for the hips and for the legs of somebody who walks: from the middle of the body, without the wood, metres. */
const HIPS = 0.27
/**
 * The hands turn the wood, and the hip pushes it aside: turning force for every radian and radian per second, by moment of
 * inertia, and the most that a person can do, newton metres.
 */
const TURNING = { stiffness: 60, damping: 13, most: 110 } as const
/** Wood goes past the body once it is longer by so much than up to there, metres, and unless it points elsewhere, radians. */
const PASSING = { longer: 0.15, from: 1, to: 1.4 } as const

const flat = ({ x, z }: Vec3): Vec3 => vec3(x, 0, z)
const crossed = (a: Vec3, b: Vec3): number => a.z * b.x - a.x * b.z

/** The part of a piece of wood between the hands and the end that is closer to the player, seen from above. */
export interface NearEnd {
  /** From the hands to the body, and to the end of the wood, metres. */
  readonly apart: number
  readonly long: number
  /** Between the two, radians: positive if the wood is to the left of the body, seen from the hands. */
  readonly angle: number
  /** Room that body and wood need together, metres. */
  readonly room: number
}

/** Null if both ends point away from the player. */
export const nearEndOf = ({ body, scale: size }: Item, { limbs }: WoodShape, held: Vec3, hips: Vec3): NearEnd | null => {
  const nodes = limbs[0]!
  const toBody = flat(sub(hips, held))
  const wayTo = (node: Vec3): Vec3 => flat(sub(add(body.translation(), rotate(body.rotation(), scale(node, size))), held))
  const [first, last] = [wayTo(nodes[0]!), wayTo(nodes.at(-1)!)]
  const isFirst = dot(first, toBody) > dot(last, toBody)
  const way = isFirst ? first : last
  const [apart, long] = [Math.hypot(toBody.x, toBody.z), Math.hypot(way.x, way.z)]
  if (dot(way, toBody) <= 0 || long < 1e-3 || apart < 1e-3) return null
  return { apart, long, angle: Math.atan2(crossed(toBody, way), dot(toBody, way)), room: HIPS + (isFirst ? nodes[0]! : nodes.at(-1)!).r * size }
}

/** How far the wood has to point away from the body, seen from the hands, so that it goes past it. Radians. */
const angleBeside = ({ apart, long, room }: NearEnd): number => {
  if (apart <= room) return Math.PI / 2
  // Up to the point where it would only just touch the body it is long enough to go past it.
  if (long * long >= apart * apart - room * room) return Math.asin(room / apart)
  return Math.acos(clamp((apart * apart + long * long - room * room) / (2 * apart * long), -1, 1))
}

/** Nobody pulls wood through their own legs: what is behind the hands goes past the body, on the side where it is already. */
export const turnAside = ({ body, mass }: Item, near: NearEnd, length: number, dt: number): void => {
  const missing = angleBeside(near) - Math.abs(near.angle)
  if (missing <= 0) return
  const inertia = (mass * length * length) / 6
  const torque = inertia * ((near.angle < 0 ? -1 : 1) * missing * TURNING.stiffness - body.angvel().y * TURNING.damping)
  const turning = vec3(0, clamp(torque, -TURNING.most, TURNING.most) * dt, 0)
  // Around itself thin wood turns a hundred times more easily: wood that slopes would spin like a top.
  const along = rotate(body.rotation(), vec3(1, 0, 0))
  body.applyTorqueImpulse(sub(turning, scale(along, dot(turning, along))), true)
}

/** How far from the body the hands have to be so that this end does not touch it, metres. */
export const roomFor = ({ long, angle, room }: NearEnd): number => room + long * Math.max(0, Math.cos(angle))

/** How much the wood goes past the body, and on which side: from -1 on the left to 1 on the right. */
export const passingOf = ({ apart, long, angle, room }: NearEnd): number =>
  (angle < 0 ? -1 : 1) * clamp01((long - (apart - room)) / PASSING.longer) * (1 - smoothstep(PASSING.from, PASSING.to, Math.abs(angle)))
