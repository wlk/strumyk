import { brookAt, BROOK_AREA } from '../world/spots/brook'
import { centerSlope, centerZ, halfWidth } from '../world/stream'
import type { WaterSim } from './waterSim'

/** From here on a place is under the water of the side brook, 0 to 1. */
const IN_BROOK = 0.5
const UNKNOWN = -2

/** Tells whether a cell belongs to the bed of the stream or of its side brook. Column by column: it is asked for thousands of cells at a time. */
export const streamBedOf = ({ nx, nz, cell, minX, minZ }: Pick<WaterSim, 'nx' | 'nz' | 'cell' | 'minX' | 'minZ'>): ((i: number, k: number) => boolean) => {
  const [first, last] = [new Int16Array(nx).fill(UNKNOWN), new Int16Array(nx)]
  const brook = new Map<number, Uint8Array>()
  const learn = (i: number): void => {
    const x = minX + (i + 0.5) * cell
    // The width is measured across the stream, which does not run straight along x.
    const [middle, half] = [centerZ(x), halfWidth(x) * Math.hypot(1, centerSlope(x))]
    first[i] = Math.max(0, Math.ceil((middle - half - minZ) / cell - 0.5))
    last[i] = Math.min(nz - 1, Math.floor((middle + half - minZ) / cell - 0.5))
    if (x > BROOK_AREA.minX && x < BROOK_AREA.maxX) brook.set(i, Uint8Array.from({ length: nz }, (_, k) => (brookAt(x, minZ + (k + 0.5) * cell) > IN_BROOK ? 1 : 0)))
  }
  return (i, k) => {
    if (first[i] === UNKNOWN) learn(i)
    return (k >= first[i]! && k <= last[i]!) || brook.get(i)?.[k] === 1
  }
}
