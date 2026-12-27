import { add, clamp01, dot, normalize, scale, sub, vec3, type Vec3 } from '../core/math'
import type { Segment } from '../physics/physicsWorld'
import { around, palmOn, type Grips } from './grips'
import type { HandPose } from './handPose'
import type { View } from './hands'
import { aheadOf, rightOf } from './head'
import { signOf, square, type Side } from './skeleton'
import { yawOf } from './stoop'
import { closedOn, laidOn, roundSurface } from './touch'

/** Both hands on the trunk, then to and fro. Seconds, metres, and how often. */
const SHAKE = { reach: 0.26, seconds: 0.92, push: 0.04, times: 2.5 } as const
/** Hands let go of a trunk when the player has gone this much further away from it, metres, or has turned away: cosine of the angle. */
const LET_GO = { further: 0.2, facing: 0 } as const
/** Hands close around trunks thinner than this, and lie flat on others, metres. */
const THIN = 0.075
/** On a thin trunk one hand is above the other, on a thick one beside it: metres from the middle. */
const APART = { above: 0.07, aside: 0.095, uneven: 0.035 } as const
/** Hands do not reach around a trunk further than this, radians. */
const AROUND = 0.95
/** For a tree of which only the point is known, metres. */
const UNKNOWN = 0.16

/** The piece of a trunk that somebody takes hold of. */
interface Stem { readonly middle: Vec3; readonly axis: Vec3; readonly radius: number }

const stemAt = (point: Vec3, segment: Segment | null, ahead: Vec3): Stem => {
  if (!segment) return { middle: add(point, scale(ahead, UNKNOWN)), axis: vec3(0, 1, 0), radius: UNKNOWN }
  const { a, b, radius } = segment
  const along = normalize(sub(b, a))
  const axis = along.y < 0 ? scale(along, -1) : along
  return { middle: add(a, scale(axis, dot(sub(point, a), axis))), axis, radius }
}

const holdAround = (side: Side, { middle, axis, radius }: Stem, ahead: Vec3, right: Vec3): HandPose => {
  const palm = add(scale(ahead, 0.75), scale(right, -0.65 * signOf(side)))
  return around(side, add(middle, scale(axis, (side === 'left' ? 1 : -1) * APART.above)), axis, palm, radius)
}

const layOn = (side: Side, { middle, axis, radius }: Stem, ahead: Vec3, right: Vec3): HandPose => {
  const angle = Math.min(AROUND, APART.aside / radius)
  const out = square(add(scale(ahead, -Math.cos(angle)), scale(right, Math.sin(angle) * signOf(side))), axis)
  const from = add(middle, scale(axis, side === 'left' ? APART.uneven : -APART.uneven))
  const surface = roundSurface(axis, radius)
  const lying = laidOn(side, palmOn(side, scale(out, radius), scale(out, -1), add(axis, scale(right, -0.25 * signOf(side)))), surface)
  return { ...lying, position: add(from, lying.position), fingers: closedOn(side, lying, surface) }
}

/** Both hands on a trunk, wherever it was seen: closed around a thin one, flat on a thick one. */
export const gripsOnTree = (point: Vec3, segment: Segment | null, yaw: number): Grips => {
  const [ahead, right] = [aheadOf(yaw), rightOf(yaw)]
  const stem = stemAt(point, segment, ahead)
  const hold = stem.radius < THIN ? holdAround : layOn
  return { left: hold('left', stem, ahead, right), right: hold('right', stem, ahead, right) }
}

/** Somebody who shakes a tree from `far` metres away. The hands stay where they are on the bark, the body rocks. */
export interface Shaking { readonly point: Vec3; readonly far: number; readonly grips: Grips; readonly time: number }

const farFrom = (point: Vec3, { eye }: View): number => Math.hypot(point.x - eye.x, point.z - eye.z)
/** The hands come from where the player stands, who may look past the trunk. */
export const beginShaking = (point: Vec3, segment: Segment | null, view: View): Shaking =>
  ({ point, far: farFrom(point, view), grips: gripsOnTree(point, segment, yawOf({ ...view, direction: sub(point, view.eye) })), time: 0 })
export const isShaken = ({ time }: Shaking): boolean => time >= SHAKE.seconds
/** Whoever shakes it has walked away, or turned around. */
export const isLetGo = ({ point, far }: Shaking, view: View): boolean =>
  farFrom(point, view) > far + LET_GO.further || dot(sub(point, view.eye), aheadOf(yawOf(view))) < LET_GO.facing
/** How far the hands are on their way to the trunk, 0..1, `ago` seconds earlier. */
export const reachedTrunk = ({ time }: Shaking, ago = 0): number => clamp01((time - ago) / SHAKE.reach)
/** How far the body is pushed toward the trunk, metres. */
export const pushOf = ({ time }: Shaking): number =>
  Math.sin(clamp01((time - SHAKE.reach) / (SHAKE.seconds - SHAKE.reach)) * SHAKE.times * 2 * Math.PI) * SHAKE.push
