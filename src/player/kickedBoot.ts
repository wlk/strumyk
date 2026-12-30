import { add, scale, vec3, type Vec3 } from '../core/math'
import type { FootPose } from './gait'
import { aheadOf, rightOf } from './head'
import { LEG_REACH } from './kick'
import { kickedBody, kickedFoot, type Swing } from './kickPose'
import { ankleOf } from './legPose'
import { BODY, signOf } from './skeleton'

/** From the ankle to the tip of the sole, metres. */
const TIP = 0.2

/**
 * The tip of the sole of a boot that kicks, for what it does to the forest. `foot` is where the leg would be without the kick, `feet` the
 * point between both. The figure that is drawn has its hips a few centimetres elsewhere on the way: the simulation has no hips.
 */
export const kickedTip = (swing: Swing, foot: FootPose, feet: Vec3, yaw: number): Vec3 => {
  const { hip } = LEG_REACH
  const [ahead, right] = [aheadOf(yaw), rightOf(yaw)]
  const joint = add(add(feet, kickedBody(swing, feet, yaw).along), add(scale(ahead, hip.ahead), add(scale(right, signOf(swing.side) * hip.aside), vec3(0, hip.up, 0))))
  const { ankle, tilt, slope, yaw: turned } = kickedFoot({ ...foot, ankle: ankleOf(foot) }, joint, swing, yaw)
  // Toes down is a positive pitch.
  const pitch = slope - tilt
  const [sin, cos] = [Math.sin(pitch), Math.cos(pitch)]
  return add(ankle, add(scale(aheadOf(turned), TIP * cos + BODY.ankle * sin), vec3(0, TIP * sin - BODY.ankle * cos, 0)))
}
