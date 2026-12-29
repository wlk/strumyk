import { dot, scale, type Vec3 } from '../core/math'
import { aheadOf, rightOf } from './head'
import type { MoveIntent } from './player'

/**
 * Feet that go somewhere by themselves, as part of what the hands do, at this pace in m/s. `speed`: how fast the body goes with a key
 * all the way down.
 */
export const ledBy = (intent: MoveIntent, pace: Vec3, speed: number, crouch: boolean): MoveIntent => {
  const wanted = scale(pace, 1 / speed)
  return { ...intent, run: false, slow: false, jump: false, crouch, forward: dot(wanted, aheadOf(intent.yaw)), right: dot(wanted, rightOf(intent.yaw)) }
}
