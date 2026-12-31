import { add, dot, length, moveToward, rotate, scale, sub, vec3, type Vec3 } from '../core/math'
import type { Touched } from './footing'
import type { HandPose } from './handPose'

/** The tips of the fingers, seen from the wrist, stay so far outside of whatever is solid, metres. A hand goes aside and back again no faster than `rate`, m/s. */
const FREE_HAND = { tips: vec3(0, -0.17, 0), outside: 0.03, rate: 3 } as const
const NOWHERE = vec3(0, 0, 0)

/**
 * A hand that does nothing goes along the surface of what its owner comes close to, instead of into it: a slope that they creep up, a boulder
 * that they stand at, a tree that they walk up to.
 */
export class FreeHand {
  private aside = NOWHERE

  /** `touched`: null for a hand that is busy. */
  update(hand: HandPose, shoulder: Vec3, touched: Touched | null, dt: number): HandPose {
    const tips = add(hand.position, rotate(hand.rotation, FREE_HAND.tips))
    const way = sub(tips, shoulder)
    const surface = touched?.(shoulder, add(tips, scale(way, FREE_HAND.outside / length(way))))
    const wanted = surface ? scale(surface.normal, Math.max(0, dot(sub(surface.point, tips), surface.normal) + FREE_HAND.outside)) : NOWHERE
    this.aside = moveToward(this.aside, wanted, FREE_HAND.rate * dt)
    return { ...hand, position: add(hand.position, this.aside) }
  }
}
