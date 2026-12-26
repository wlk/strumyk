import { smoothstep } from '../core/math'

/** Eyes this high above the ground begin to look over the mist, and see over most of it. Metres. */
const HEIGHT = { from: 2.2, to: 6.8 } as const
/** Share of the mist that is left for eyes high above the ground. */
export const THIN = 0.62

/** 0 for somebody who stands on the ground, 1 on top of the tower. */
export const riseAbove = (eyeAboveGround: number): number => smoothstep(HEIGHT.from, HEIGHT.to, eyeAboveGround)
