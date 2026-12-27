import { add, rotate, vec3 } from '../core/math'
import { BODY, SIDES, SOLE, type FigurePose, type Side } from './skeleton'

/** The sole of a boot: the middle of it, and where the toes point. Yaw 0 is toward -z, like the view. */
export interface Sole { readonly x: number; readonly y: number; readonly z: number; readonly yaw: number }

const soleOf = (pose: FigurePose, side: Side): Sole => {
  const { position, rotation } = pose.get(`${side}:foot`)!
  const toes = rotate(rotation, vec3(0, 0, -1))
  return { ...add(position, rotate(rotation, vec3(0, -BODY.ankle, -SOLE))), yaw: Math.atan2(-toes.x, -toes.z) }
}

/** Both boots where they are drawn, the left one first. */
export const solesOf = (pose: FigurePose): readonly Sole[] => SIDES.map((side) => soleOf(pose, side))
