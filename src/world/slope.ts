import { terrainHeight } from './terrain'

/** Half of the stretch over which the slope counts, metres. */
const LIE = 0.9

/** Steepness of the original ground, rise per run. */
export const slopeAt = (x: number, z: number): number =>
  Math.hypot(terrainHeight(x + LIE, z) - terrainHeight(x - LIE, z), terrainHeight(x, z + LIE) - terrainHeight(x, z - LIE)) / (LIE * 2)
