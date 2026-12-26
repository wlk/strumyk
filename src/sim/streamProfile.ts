import { clamp, lerp, smoothstep } from '../core/math'
import { BED_HOLLOW, bedHeight, halfWidth } from '../world/stream'

const MANNING = 0.045
/** Slope of the bed is taken over this many metres up and down, so single steps do not count. */
const REACH = 3
const FLATTEST = 0.004

/** Mean of depth^(5/3) across a hollow bed whose edges lie `level` below the surface: what the discharge depends on. */
const conveyance = (level: number): number => {
  const parts = 24
  return Array.from({ length: parts }, (_, i) => Math.max(0, level + BED_HOLLOW * (1 - ((i + 0.5) / parts) ** 2)) ** (5 / 3)).reduce((a, b) => a + b, 0) / parts
}
const TABLE = { lowest: -BED_HOLLOW, step: 0.004, conveyances: Array.from({ length: 160 }, (_, n) => conveyance(-BED_HOLLOW + n * 0.004)) } as const

/** The inverse: how high the water stands above the edges of the bed. */
const levelFor = (wanted: number): number => {
  const { lowest, step, conveyances: known } = TABLE
  let [lo, hi] = [0, known.length - 1]
  while (hi - lo > 1) { const middle = (lo + hi) >> 1; if (known[middle]! > wanted) hi = middle; else lo = middle }
  return lowest + step * lerp(lo, hi, clamp((wanted - known[lo]!) / (known[hi]! - known[lo]!), 0, 1))
}

export interface Columns { readonly nx: number; readonly minX: number; readonly cell: number }

/** How high the undisturbed stream stands along its way, for any discharge. */
export class StreamProfile {
  private readonly bed: Float32Array
  /** Friction, width and slope of a column in one number: times the discharge it gives the conveyance. */
  private readonly drag: Float32Array

  constructor({ nx, minX, cell }: Columns) {
    const at = (i: number): number => minX + (i + 0.5) * cell
    this.bed = Float32Array.from({ length: nx }, (_, i) => bedHeight(at(i)))
    this.drag = Float32Array.from({ length: nx }, (_, i) => {
      const slope = Math.max(FLATTEST, (bedHeight(at(i) - REACH) - bedHeight(at(i) + REACH)) / (2 * REACH))
      return MANNING / (2 * halfWidth(at(i)) * Math.sqrt(slope))
    })
  }

  /** Surface height of every column. From the lower end up: a hollow is full when its water reaches the next sill downstream. */
  levels(inflow: number): Float32Array {
    const levels = new Float32Array(this.bed.length)
    let level = -Infinity
    for (let i = levels.length - 1; i >= 0; i--) {
      level = Math.max(level, this.bed[i]! + levelFor(this.drag[i]! * Math.max(0, inflow)))
      levels[i] = level
    }
    return levels
  }

  /** Half of the width to fill in a column: deep water also stands on the edge of the bank. */
  shore(i: number, x: number, level: number): number {
    return halfWidth(x) + 0.8 * smoothstep(0.1, 0.2, level - this.bed[i]!)
  }
}
