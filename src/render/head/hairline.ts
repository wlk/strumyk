import { lerp, smoothstep } from '../../core/math'

/** How far short hair stands off the skin, metres. */
export const HAIR_THICK = 0.0028
/** Over this distance it gets as thick as that, metres. */
const SOFT = 0.016

/**
 * Hair that a hat leaves free: a short one, 0 where there is none, 1 where it is thick. It grows in front of the ears, around them,
 * and down to the nape. Seen from the point between the eyes: to the side, up, and ahead from the middle of the neck, metres.
 */
export const hairAt = (x: number, up: number, ahead: number): number => {
  // In front of an ear it ends in a point, at the temple it draws back, in the neck it reaches lower in the middle.
  const temple = 0.034 - 0.35 * smoothstep(0, 0.05, up) * 0.03
  const nape = lerp(-0.082, -0.058, smoothstep(0.02, 0.06, x))
  const low = lerp(nape, -0.03, smoothstep(-0.03, 0.004, ahead))
  return smoothstep(0, SOFT, up - low) * smoothstep(0, SOFT, temple - ahead)
}
