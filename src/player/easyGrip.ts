import { add, clamp, cross, dot, quatFromAxis, quatInverse, rotate, scale, vec3, type Vec3 } from '../core/math'
import type { WoodPlace } from './alongWood'
import { handOn } from './handle'
import type { HandPose } from './handPose'
import { signOf, square, type BonePose, type Side } from './skeleton'
import { strainOn } from './wrist'

/** Which end of the wood the thumb points to. */
export type Thumb = 1 | -1
/** How a hand holds wood: `palm` is where its palm faces, seen from the wood. Null: from above, the way that the arm gets there. */
export interface Hold { readonly thumb: Thumb; readonly palm: Vec3 | null }
export interface Arm { readonly side: Side; readonly at: Vec3; readonly yaw: number }

/** Palms press from above, at least a little: nobody gets below what lies on the ground. */
const FROM_ABOVE = vec3(0, -0.45, 0)
/** Compared with that, a palm that has found its place stays there, whatever the arm does. */
const FIRMLY = 20
/** On how many sides of the wood a palm looks for its place. */
const SIDES_OF_WOOD = 12
/**
 * Strain of a wrist, where 1 is the most that it can do. A palm slides on from `tired`, and rather to a place that is close: `far` is what
 * a radian counts, and `gain` what it has to be better by: where no place is easy, hands would tremble between two that are alike.
 * A thumb turns around only from `most` on, and if that strains the wrist this much less.
 */
const STRAIN = { tired: 0.8, far: 0.15, gain: 0.05, most: 0.95, less: 0.85 } as const
/** How fast a palm slides around the wood, radians per second. */
const SLIDING = 4
/** Palms that are this close to where they would lie from above lie there, radians. */
const THERE = 0.02

/** One hand around a piece of wood that is at `at`. */
export const holdWood = ({ middle, axis, radius }: WoodPlace, at: BonePose, arm: Arm, { thumb, palm }: Hold): HandPose =>
  handOn(
    { place: add(at.position, rotate(at.rotation, middle)), toThumb: scale(rotate(at.rotation, axis), thumb), radius }, arm,
    palm ? scale(rotate(at.rotation, palm), FIRMLY) : FROM_ABOVE,
  )

/** Where the palm of this hand faces, seen from the wood. */
const palmOf = ({ axis }: WoodPlace, at: BonePose, { side }: Arm, hand: HandPose): Vec3 =>
  square(rotate(quatInverse(at.rotation), rotate(hand.rotation, vec3(-signOf(side), 0, 0))), axis)
/** From one side of the wood to another one, the shorter way around it, radians. */
const between = (from: Vec3, to: Vec3, axis: Vec3): number => Math.atan2(dot(cross(from, to), axis), dot(from, to))
const slid = (from: Vec3, to: Vec3, axis: Vec3, most: number): Vec3 => rotate(quatFromAxis(axis, clamp(between(from, to, axis), -most, most)), from)

/** Back to a palm that lies on it from above. */
export const holdFromAbove = (place: WoodPlace, at: BonePose, arm: Arm, now: Hold, dt: number): Hold => {
  if (!now.palm) return now
  const above = palmOf(place, at, arm, holdWood(place, at, arm, { ...now, palm: null }))
  return { ...now, palm: Math.abs(between(now.palm, above, place.axis)) < THERE ? null : slid(now.palm, above, place.axis, SLIDING * dt) }
}

/** How people hold wood that hangs from their hands: palms slide to where it is easy for the wrist, and thumbs turn around if they may and if that helps a lot. */
export const holdEasily = (place: WoodPlace, at: BonePose, arm: Arm, now: Hold, mayTurn: boolean, dt: number): Hold => {
  const { axis } = place
  const palm = now.palm ?? palmOf(place, at, arm, holdWood(place, at, arm, now))
  const strain = (hold: Hold): number => {
    const hand = holdWood(place, at, arm, hold)
    return strainOn({ side: arm.side, shoulder: arm.at, pole: hand.elbow ?? vec3(0, -1, 0) }, hand)
  }
  const stay = now.palm ? now : { ...now, palm }
  const here = strain(stay)
  if (here < STRAIN.tired) return stay
  const best = (thumb: Thumb, far: number): { readonly hold: { readonly thumb: Thumb; readonly palm: Vec3 }; readonly strain: number } =>
    Array.from({ length: SIDES_OF_WOOD }, (_, i) => {
      const angle = (i / SIDES_OF_WOOD - 0.5) * 2 * Math.PI
      const hold = { thumb, palm: rotate(quatFromAxis(axis, angle), palm) }
      return { hold, strain: strain(hold) + Math.abs(angle) * far }
    }).reduce((a, b) => (b.strain < a.strain ? b : a))
  const same = best(now.thumb, STRAIN.far)
  if (mayTurn && same.strain > STRAIN.most) {
    const turned = best(now.thumb > 0 ? -1 : 1, 0)
    if (turned.strain < same.strain * STRAIN.less) return turned.hold
  }
  return same.strain > here - STRAIN.gain ? stay : { ...now, palm: slid(palm, same.hold.palm, axis, SLIDING * dt) }
}
