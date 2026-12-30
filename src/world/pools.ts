import { nearestIn } from '../core/tables'
import { bedHeight, WORLD } from './stream'
import { terrainHeight } from './terrain'

/** The bed is looked at every so many metres. */
const STEP = 0.1
/** Where water stands less deep than this in the middle of the stream, it is no pond, metres. */
const POND = 0.12
/** Water runs over a sill and rises after rain: only what lies so much higher than the sill stays dry, metres. */
const DRY = 0.1

/** The height of the highest sill from each place of the stream on downstream: as high water stands where it is held back. */
const levels = (() => {
  const rows = new Float64Array(Math.round((WORLD.farMaxX - WORLD.farMinX) / STEP) + 1)
  let sill = -Infinity
  for (let n = rows.length - 1; n >= 0; n--) rows[n] = sill = Math.max(sill, bedHeight(WORLD.farMinX + n * STEP))
  return rows
})()

/** How high water stands along the stream, without the few centimetres that it needs to run over the next sill. */
export const stillLevel = (x: number): number => nearestIn(levels, Math.round((x - WORLD.farMinX) / STEP))

/** Whether a place lies in one of the ponds or in the lake, or so close above the water that its roots would drown. */
export const isFlooded = (x: number, z: number): boolean => {
  if (Math.abs(z) >= WORLD.halfZ) return false
  const level = stillLevel(x)
  return level - bedHeight(x) > POND && terrainHeight(x, z) < level + DRY
}
