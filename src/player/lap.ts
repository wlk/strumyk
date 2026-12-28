import { add, vec3 } from '../core/math'
import { elbowOf } from './carrying'
import { palmOn } from './grips'
import { placedAt, type HandPose } from './handPose'
import type { Thing } from './reach'
import { signOf, THIGH, type BonePose, type Side } from './skeleton'
import { closedOn, laidOn, roundSurface } from './touch'

/** Hands come to rest on the thighs when their owner has got down this far, and leave them when they get up again: a share of the way. */
const RESTS_FROM = 0.8
/**
 * Where a hand lies: this share of the way to the knee, on a leg that is so thick there with its trousers, metres. The fingers point a little
 * inward, and the elbows out and back.
 */
const PLACE = { along: 0.62, radius: 0.079, inward: 0.3 } as const
const ELBOW = vec3(0.75, -0.5, 0.45)

/** A hand on the thigh of its side, seen from the hip: the bone hangs down (-y), and its front is -z. */
const onThigh = (side: Side): HandPose => {
  const surface = roundSurface(vec3(0, 1, 0), PLACE.radius)
  const palm = palmOn(side, vec3(0, 0, -PLACE.radius), vec3(0, 0, 1), vec3(-signOf(side) * PLACE.inward, -1, 0))
  const lying = laidOn(side, palm, surface)
  return { ...lying, position: add(lying.position, vec3(0, -THIGH * PLACE.along, 0)), fingers: closedOn(side, lying, surface) }
}
/** Worked out when somebody sits for the first time: fingers take a while to close. */
let laid: Readonly<Record<Side, HandPose>> | null = null

/** What a hand of a sitter does that has nothing else to do: it lies on the thigh and goes with it. Null while its owner is on the way. */
export const onLap = (side: Side, thigh: BonePose, share: number, chest: number): { readonly grip: HandPose; readonly thing: Thing } | null => {
  if (share < RESTS_FROM) return null
  laid ??= { left: onThigh('left'), right: onThigh('right') }
  return { grip: { ...placedAt(thigh.position, thigh.rotation, laid[side]), elbow: elbowOf(side, ELBOW, chest) }, thing: { what: laid, at: thigh, id: null } }
}
