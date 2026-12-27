import { clamp, lerp } from '../core/math'
import { barHeight, BARS, BED_HOLLOW, bedHeight, halfWidth, SOURCE_X } from '../world/stream'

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

/** Discharge over one metre of a dam for water standing h above it is this times h^1.5, measured with the solver. */
const CREST_FLOW = 4.2
/** Tops of a dam across the stream, every `width` metres. */
interface Crest { readonly column: number; readonly tops: readonly number[]; readonly width: number }

const crestOf = (x: number, column: number): Crest => {
  const width = 0.1
  return { column, width, tops: Array.from({ length: 121 }, (_, n) => barHeight(x, (n - 60) * width)) }
}

/** How high above the bed the water stands behind a dam that lets this discharge over. */
const crestLevel = ({ tops, width }: Crest, inflow: number): number => {
  let [lo, hi] = [Math.min(...tops), Math.max(...tops) + 1]
  for (let i = 0; i < 24; i++) {
    const level = (lo + hi) / 2
    const flow = tops.reduce((sum, top) => sum + CREST_FLOW * Math.max(0, level - top) ** 1.5 * width, 0)
    if (flow > inflow) hi = level
    else lo = level
  }
  return hi
}

export interface Columns {
  readonly nx: number
  readonly minX: number
  readonly cell: number
  /** Side brooks: where they join, and the share of the discharge that the stream has only from there on. */
  readonly brooks?: readonly { readonly mouth: number; readonly share: number }[]
}

/** How high the undisturbed stream stands along its way, for any discharge. */
export class StreamProfile {
  private readonly bed: Float32Array
  /** Friction, width and slope of a column in one number: times the discharge it gives the conveyance. */
  private readonly drag: Float32Array
  private readonly crests: readonly Crest[]
  /** Share of the discharge that has reached each column. */
  private readonly carried: Float32Array
  /** Above the source there is no water. */
  private readonly first: number

  constructor({ nx, minX, cell, brooks = [] }: Columns) {
    const at = (i: number): number => minX + (i + 0.5) * cell
    this.bed = Float32Array.from({ length: nx }, (_, i) => bedHeight(at(i)) - barHeight(at(i), 0))
    this.crests = BARS.map((bar) => crestOf(bar.x, Math.floor((bar.x - minX) / cell)))
    this.carried = Float32Array.from({ length: nx }, (_, i) => brooks.reduce((left, { mouth, share }) => (at(i) < mouth ? left - share : left), 1))
    this.first = clamp(Math.ceil((SOURCE_X - minX) / cell), 0, nx)
    this.drag = Float32Array.from({ length: nx }, (_, i) => {
      const slope = Math.max(FLATTEST, (bedHeight(at(i) - REACH) - bedHeight(at(i) + REACH)) / (2 * REACH))
      return MANNING / (2 * halfWidth(at(i)) * Math.sqrt(slope))
    })
  }

  /** Surface height of every column. From the lower end up: a hollow is full when its water reaches the next sill downstream. */
  levels(inflow: number): Float32Array {
    const levels = new Float32Array(this.bed.length)
    const dams = new Map(this.crests.map((crest) => [crest.column, crestLevel(crest, Math.max(0, inflow) * (this.carried[crest.column] ?? 1))]))
    let level = -Infinity
    levels.fill(-Infinity, 0, this.first)
    for (let i = levels.length - 1; i >= this.first; i--) {
      const dam = dams.get(i) ?? -Infinity
      level = Math.max(level, this.bed[i]! + dam, this.bed[i]! + levelFor(this.drag[i]! * this.carried[i]! * Math.max(0, inflow)))
      levels[i] = level
    }
    return levels
  }
}
