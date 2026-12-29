import { constants } from '../../core/constants'
import { clamp, lerp, smoothstep } from '../../core/math'
import { fbm2, noise2 } from '../../core/noise'
import { readerOf } from '../../core/tables'
import { headwall, hillside } from '../naturalGround'
import { bankHeight, centerZ, ravineWeight, streamDistance, valleyHeight, valleyWidth, WORLD } from '../stream'
import { formed } from './forms'
import { MOUNTAIN, mountainHeight, nearMountain, topShape, topShare } from './mountain'

/** Falls, pools and bends of the stream are not felt far from it: averages over this many metres to both sides, looked up every `step` metres. */
const EVEN = { reach: 26, step: 2 } as const
const evened = (f: (x: number) => number): ((x: number) => number) => {
  const { reach, step } = EVEN
  const [from, to] = [WORLD.farMinX - step, WORLD.farMaxX + step]
  const count = Math.round((to - from) / step) + 1
  const values = Float64Array.from({ length: count }, (_, i) => f(clamp(from + i * step, WORLD.farMinX, WORLD.farMaxX)))
  const wide = reach / step
  const table = values.map((_, i) => {
    let [sum, weights] = [0, 0]
    for (let n = -wide; n <= wide; n++) {
      const weight = (1 - (n / (wide + 1)) ** 2) ** 2
      sum += weight * values[clamp(i + n, 0, count - 1)]!
      weights += weight
    }
    return sum / weights
  })
  return readerOf(table, { from, step })
}

/** The bed of the stream without its steps and pools, the banks above it, and the middle of the valley. */
const [level, banks, middle] = [evened(valleyHeight), evened(bankHeight), evened(centerZ)]

/**
 * The land begins this far outside of what was laid out along the stream, and is only itself after so many metres more. Both are
 * measured from the middle of the valley: distances from the stream jump on the inner sides of its bends, and with them the
 * slopes would be folded. It winds outward by up to `winding`, so that no straight edge runs along the valley. Where a bend comes
 * close to it, it keeps away from the stream itself, over `bend` metres.
 */
const BORDER = constants({ outside: 0.5, soft: 8, winding: 3.5, long: 21, bend: 4 })
/** What the slopes are like changes from place to place along a winding line, not straight across the valley: metres. */
const WINDING = constants({ by: 16, size: 27, from: 12, full: 36 })
/** Swells of the land: their size and height, metres, and from which distance on they are there. */
const SWELLS = constants({ wide: 52, high: 6.5, small: 19, low: 1.5, from: 12, full: 34 })
/** Far out the land rises to ridges, so that nobody sees where it ends: from and to which distance, and how high, metres. */
const RIM = constants({ from: 50, to: 112, height: 11 })
/** The land is dry: it lies at least so high above the stream, metres. */
const DRY = 0.7
/** The larger one of two numbers, without an edge anywhere: `softMax` of core/math.ts is only soft where both are close. */
const smoothMax = (a: number, b: number, soft: number): number => {
  const over = a - b
  return b + (over + Math.sqrt(over * over + soft * soft)) / 2
}

const slopedHeight = (x: number, z: number): number => {
  const off = z - middle(x)
  const away = Math.abs(off)
  const along = x + WINDING.by * noise2(z / WINDING.size, x / 90 + 4) * smoothstep(WINDING.from, WINDING.full, away)
  const floor = level(x)
  const swells = (fbm2(x / SWELLS.wide + 3, z / SWELLS.wide - 9, 3) * SWELLS.high + fbm2(x / SWELLS.small - 17, z / SWELLS.small + 23, 2) * SWELLS.low) * smoothstep(SWELLS.from, SWELLS.full, away)
  const hills = (swells + RIM.height * smoothstep(RIM.from, RIM.to, away)) * (1 - nearMountain(x, z))
  const slopes = hillside(along, off, ravineWeight(along)) + away * 0.045 + hills
  const land = formed(x, z, floor + banks(x) + smoothMax(slopes, DRY, 1.2), floor)
  return land + mountainHeight(x, z) + headwall(x, z) + fbm2(x * 0.13, z * 0.13, 3) * 0.4 + fbm2(x * 0.8, z * 0.8, 3) * 0.11
}
const SUMMIT = slopedHeight(MOUNTAIN.x, MOUNTAIN.z)

/** The land away from the stream, as if there were no valley, and before anybody walked a path into it. */
export const untroddenHeight = (x: number, z: number): number => {
  const top = topShare(x, z)
  if (top === 0) return slopedHeight(x, z)
  return lerp(slopedHeight(x, z), SUMMIT + topShape(x, z), top)
}

/** 0 where the ground follows the stream, 1 where it is land of its own. */
export const landShare = (x: number, z: number): number => {
  const off = z - middle(x)
  const side = off < 0 ? -1 : 1
  const width = valleyWidth(x, side)
  const from = width + BORDER.outside + BORDER.winding * (0.5 + 0.5 * noise2(x / BORDER.long, side * 5 + 40))
  const share = smoothstep(from, from + BORDER.soft, Math.abs(off))
  return share === 0 ? 0 : share * smoothstep(width, width + BORDER.bend, Math.abs(streamDistance(x, z)))
}
