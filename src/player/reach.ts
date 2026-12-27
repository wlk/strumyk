import { add, minimumJerk, rotate, scale, smoothstep, vec3 } from '../core/math'
import { mixBends, mixHands, type FingerBends, type HandPose } from './handPose'
import { signOf, type BonePose, type Side } from './skeleton'

/** A hand on its way to a thing: how far it is, and how far the body is bent toward it, 0..1. Null for a hand that does something else. */
export interface Reach { readonly hand: number; readonly body: number }
export type Reaching = Readonly<Record<Side, Reach | null>>
/**
 * What a hand is on, or on its way to, and where that is: hands go with it. `what` changes as soon as the hand does something
 * else, also with the same thing. `id`: the loose thing that it is, or null for one that stays where it is.
 */
export interface Thing { readonly what: object | number; readonly at: BonePose; readonly id: number | null }
export type Things = Readonly<Record<Side, Thing | null>>

/** The hand travels for this part of the time. In the rest the fingers close. */
const TRAVEL = 0.86
/** The hand is opened on its way, widest at about two thirds of it, and closes while it slows down. */
const OPENING = { from: 0.05, to: 0.6 } as const
const CLOSING = { from: 0.68, to: 1 } as const
const OPEN: FingerBends = [[0, 0, 0], [0.02, 0.14, 0.08], [0.02, 0.14, 0.08], [0.04, 0.16, 0.1], [0.06, 0.2, 0.12]]
/** The palm comes from beside the thing, not through it, metres. */
const BESIDE = { distance: 0.05, from: 0.45, to: 0.92 } as const

/** From wherever the hand is to its grip, the way people reach: quickest in the middle, with the fingers opened for the thing. */
export const approach = (side: Side, from: HandPose, grip: HandPose, progress: number): HandPose => {
  const palm = rotate(grip.rotation, vec3(-signOf(side), 0, 0))
  const beside = add(grip.position, scale(palm, -BESIDE.distance * (1 - smoothstep(BESIDE.from, BESIDE.to, progress))))
  const opened = mixBends(from.fingers, OPEN, smoothstep(OPENING.from, OPENING.to, progress))
  return {
    ...mixHands(from, { ...grip, position: beside }, minimumJerk(progress / TRAVEL)),
    fingers: mixBends(opened, grip.fingers, smoothstep(CLOSING.from, CLOSING.to, progress)),
  }
}
