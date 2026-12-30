import type { WaterSim } from '../src/sim/waterSim'
import { halfWidth, zAt } from '../src/world/stream'

/** A place on the bank on the side of -z, so many metres from the water. */
export const spotAt = (x: number, fromWater: number): readonly [x: number, z: number] => [x, zAt(x, -(halfWidth(x) + fromWater))]
/** The deepest place between the banks: that is where somebody wades. */
export const deepestAt = (water: WaterSim, x: number): number => {
  const places = Array.from({ length: 21 }, (_, n) => zAt(x, ((n - 10) / 10) * halfWidth(x)))
  return places.reduce((best, z) => (water.depthAt(x, z) > water.depthAt(x, best) ? z : best))
}
