import { add, clamp, length, normalize, quatMix, scale, smoothstep, vec3, type Vec3 } from '../core/math'
import { handTurn, RELAXED, type HandPose } from './handPose'
import { signOf, square, type Side } from './skeleton'

/** Seconds from the moment when a hand that has thrown something opens until it is back where it usually is, and until it comes to rest on the way. */
export const FOLLOW_SECONDS = 0.62
const BRAKING = 0.36
/** A hand that is faster than this when it lets go has thrown something, m/s. */
const THROWN = 1.2
/**
 * An arm cannot stop at once. The hand goes on for `ONWARD` the way it was going, and swings down to `END`: one hand to the other
 * side of the body, two hands straight down. Metres from where it opened, for the right hand, seen from the camera.
 */
const ONWARD = 0.24
const END = { alone: vec3(-0.3, -0.42, 0.06), both: vec3(0, -0.22, -0.02) } as const
/** It comes to the end from above and ahead: the arm swings around the shoulder. */
const ARC = vec3(0, 0.2, -0.14)
/** The faster the hand, the more of the way it covers at the beginning. */
const HASTE = { least: 1.7, most: 6 } as const
/** Where the fingers point at the end, right hand. */
const FINGERS = { alone: normalize(vec3(-0.35, -0.55, -0.76)), both: normalize(vec3(-0.05, -0.2, -1)) } as const

/** A hand at the moment when it threw something, seen from the camera. */
export interface Follow { readonly from: HandPose; readonly velocity: Vec3; readonly kind: 'alone' | 'both' }

/** Null for a hand that has only put something down. */
export const followOf = (from: HandPose, velocity: Vec3, alone: boolean): Follow | null =>
  length(velocity) > THROWN ? { from, velocity, kind: alone ? 'alone' : 'both' } : null

/** The hand `time` seconds later. */
export const followThrough = (side: Side, { from, velocity, kind }: Follow, time: number): HandPose => {
  const mirrored = ({ x, y, z }: Vec3): Vec3 => vec3(x * signOf(side), y, z)
  const haste = clamp((length(velocity) * BRAKING) / (3 * ONWARD), HASTE.least, HASTE.most)
  const t = 1 - (1 - Math.min(1, time / BRAKING)) ** haste
  const end = mirrored(END[kind])
  // A curve that begins in the direction of the throw, with its speed.
  const way = add(add(scale(normalize(velocity), 3 * ONWARD * t * (1 - t) ** 2), scale(add(end, mirrored(ARC)), 3 * t * t * (1 - t))), scale(end, t ** 3))
  const pointing = mirrored(FINGERS[kind])
  const inLine = handTurn(side, pointing, square(vec3(0, -1, 0), pointing))
  return { position: add(from.position, way), rotation: quatMix(from.rotation, inLine, smoothstep(0, 0.8, t)), fingers: RELAXED, ...(from.elbow ? { elbow: from.elbow } : {}) }
}
