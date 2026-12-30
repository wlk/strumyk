import { rotate, vec3, type Vec3 } from '../src/core/math'
import type { Bone, FigurePose } from '../src/player/skeleton'

/** Where a bone begins. */
export const place = (pose: FigurePose, bone: Bone): Vec3 => pose.get(bone)!.position
/** Which way its front looks, seen from above: a yaw. */
export const directionOf = (pose: FigurePose, bone: Bone): number => {
  const ahead = rotate(pose.get(bone)!.rotation, vec3(0, 0, -1))
  return Math.atan2(-ahead.x, -ahead.z)
}
