import { constants } from '../core/constants'
import { clamp } from '../core/math'
import { Blockage, type AddBlockage, type BlockedCell, type Obstacle } from './blockage'
import { FILM, G, updateFaces, updateFacesAlong } from './faces'

const COURANT = 0.65
/** Velocities are never reported higher than this: thin films divide by next to nothing. Metres per second. */
const FASTEST = 2.5
const MAX_SUBSTEPS = 6
/**
 * With a focus set, columns further away than `distance` take only every n-th step, and beyond `last` nothing
 * moves: metres and n. Where the water is wide the slow part begins earlier, after so many cells to both
 * sides together, but never closer than `least`.
 */
export const FAR = constants({ distance: 48, every: 4, last: 72, least: 12, cells: 36_000 })
/** The slow parts up and down the stream take their turns in different steps. */
const UPSTREAM = 0
const DOWNSTREAM = FAR.every / 2
/**
 * Where the water has become steady, its discharges are worked out only in every n-th step. They still flow in every step, so
 * nothing is lost. A wave wakes the columns before it: one per step is faster than any wave.
 */
const STEADY_EVERY = 4
/** Fraction of the way blockages move to their target per step. */
const BLOCKAGE_EASE = 0.12
/**
 * Water stands still when neighbours are level to within `slope` metres and no more than `flow` m²/s goes from one to the other.
 * Less than `thin` metres is only what dries on the shore. Water that stands more than `over` metres above a brim runs over it.
 */
const CALM = { slope: 7e-4, flow: 1e-4, thin: 0.003, over: 0.001 } as const

interface SourceSpot { readonly x: number; readonly z: number; readonly radius: number }

export interface WaterSimOptions {
  readonly nx: number
  readonly nz: number
  readonly cell: number
  readonly minX: number
  readonly minZ: number
  /** Without it all columns are closed until they are opened one after the other. */
  readonly bed?: (x: number, z: number) => number
  /** Where the water comes out of the ground. Without it, it comes in over the upper edge. */
  readonly source?: SourceSpot
  /** Side brooks: each brings a share of the inflow, and the stream above it has so much less. */
  readonly springs?: readonly (SourceSpot & { readonly share: number })[]
  /** Manning roughness of a natural stream bed. */
  readonly manning?: number
  /** Loss of very thin films into the ground, m/s. */
  readonly seepage?: number
  /** No source and no outflow. */
  readonly closed?: boolean
}

/** How a column takes a new flow: times the old one, how much higher the water stands, and between which rows. */
export interface FlowChange { readonly ratio: number; readonly lift: number; readonly shore: readonly [from: number, to: number] }

/**
 * Shallow water on a regular grid, local-inertial scheme (Bates et al. 2010, de Almeida 2012).
 * Water really piles up behind blocked cells and spills over when it rises above them.
 * Buffers are updated in place: this runs 60 times a second.
 *
 * Cells are stored x-major: index = i * nz + k. Water outside of `lo`..`hi` rests: everybody sees it, but nobody works it
 * out before something touches it. See `rest`.
 */
export class WaterSim {
  readonly nx: number
  readonly nz: number
  readonly cell: number
  readonly minX: number
  readonly minZ: number
  /** `FAR`, counted in columns of this grid. */
  private readonly far: Readonly<Record<keyof typeof FAR, number>>
  readonly bed: Float32Array
  readonly depth: Float32Array
  readonly blockage: Blockage
  /** Wet range of every column (inclusive, lo > hi when dry), widened by one cell. */
  readonly lo: Int16Array
  readonly hi: Int16Array
  private readonly qx: Float32Array
  private readonly qz: Float32Array
  /** Range of faces per column that carry a discharge; all others are 0. */
  private readonly faceLo: Int16Array
  private readonly faceHi: Int16Array
  /** Discharges of the current and the previous column before this step. */
  private readonly before: Float32Array
  private readonly beforeLeft: Float32Array
  /** The same for the faces across one column. */
  private readonly across: Float32Array
  /** Share of its discharges that a cell can give, and the columns where some cell cannot give all. */
  private readonly give: Float32Array
  private readonly short: Uint8Array
  /** Columns where the water stirred when it was last worked out, and how many steps they have been waiting since then. */
  private readonly stirred: Uint8Array
  private readonly waited: Uint8Array
  /** Columns that have their turn in this step: the same number again, 0 for all others. */
  private readonly due: Uint8Array
  private round = 0
  private turns = 0
  /** Scratch copy of lo and hi while they are rebuilt. */
  private readonly oldRanges: Int16Array
  private sourceCells: readonly number[] = []
  private readonly springs: NonNullable<WaterSimOptions['springs']>
  /** The cells of each spring; none until its columns are open. */
  private springCells: readonly (readonly number[])[]
  /** Columns whose bed is known. */
  private readonly open: Uint8Array
  readonly manning2: number
  private readonly seepage: number
  private readonly closed: boolean
  private readonly source: WaterSimOptions['source'] | null
  private deepest = 0.1
  /** Columns from..to-1 are part of the current pass. */
  private from = 0
  private to = 0
  private focus: number | null = null
  private pass = 0
  /** Greatest depth found in the last pass that went far up, and in the last one that went far down. */
  private readonly deepestOf = [0.1, 0.1]
  private totals = { inflow: 0, outflow: 0, seeped: 0 }
  private lastOutflow = 0

  constructor(options: WaterSimOptions) {
    const { nx, nz, cell, minX, minZ } = options
    this.nx = nx
    this.nz = nz
    this.cell = cell
    this.far = { ...FAR, distance: Math.round(FAR.distance / cell), last: Math.round(FAR.last / cell), least: Math.round(FAR.least / cell) }
    this.minX = minX
    this.minZ = minZ
    this.manning2 = (options.manning ?? 0.045) ** 2
    this.seepage = options.seepage ?? 4e-5
    this.closed = options.closed ?? false
    const count = nx * nz
    this.bed = new Float32Array(count)
    this.depth = new Float32Array(count)
    this.give = new Float32Array(count)
    this.short = new Uint8Array(nx)
    this.stirred = new Uint8Array(nx).fill(1)
    this.waited = new Uint8Array(nx)
    this.due = new Uint8Array(nx)
    this.qx = new Float32Array((nx + 1) * nz)
    this.qz = new Float32Array(nx * (nz + 1))
    this.faceLo = new Int16Array(nx + 1).fill(nz)
    this.faceHi = new Int16Array(nx + 1).fill(-1)
    this.before = new Float32Array(nz)
    this.beforeLeft = new Float32Array(nz)
    this.across = new Float32Array(nz + 1)
    this.oldRanges = new Int16Array(nx * 2)
    this.lo = new Int16Array(nx).fill(nz)
    this.hi = new Int16Array(nx).fill(-1)
    this.blockage = new Blockage(count, nz, nx)
    this.open = new Uint8Array(nx)
    this.source = options.source ?? null
    this.springs = options.springs ?? []
    this.springCells = this.springs.map(() => [])
    const { bed } = options
    if (bed) this.openColumns(0, nx, (i, k) => bed(minX + (i + 0.5) * cell, minZ + (k + 0.5) * cell))
  }

  /** Learn the bed of columns from..to-1. Only open columns can hold water. */
  openColumns(from: number, to: number, bed: (i: number, k: number) => number): void {
    const { nz } = this
    for (let i = Math.max(0, from); i < Math.min(this.nx, to); i++) {
      for (let k = 0; k < nz; k++) this.bed[i * nz + k] = bed(i, k)
      this.open[i] = 1
    }
    if (this.closed) return
    if (this.sourceCells.length === 0) this.sourceCells = this.findSourceCells()
    this.springCells = this.springCells.map((cells, n) => (cells.length > 0 ? cells : this.cellsAround(this.springs[n]!)))
  }

  isOpen(i: number): boolean { return this.open[i] === 1 }

  /** The cells around the source or, without one, the lowest cells of the first columns receive the inflow. */
  private findSourceCells(): readonly number[] {
    if (this.source) return this.cellsAround(this.source)
    const cells: number[] = []
    if (!this.open[1] || !this.open[3]) return []
    for (let i = 1; i < 4; i++) {
      const row = Array.from({ length: this.nz }, (_, k) => i * this.nz + k)
      const lowest = Math.min(...row.map((c) => this.bed[c]!))
      cells.push(...row.filter((c) => this.bed[c]! < lowest + 0.05))
    }
    return cells
  }

  /** Nothing as long as the columns there are closed. */
  private cellsAround({ x, z, radius }: SourceSpot): readonly number[] {
    const cells: number[] = []
    const [ci, ck, r] = [this.columnAt(x), this.rowAt(z), Math.ceil(radius / this.cell)]
    if (!this.open[ci - r] || !this.open[ci + r]) return []
    for (let i = ci - r; i <= ci + r; i++) for (let k = ck - r; k <= ck + r; k++) if (Math.hypot(i - ci, k - ck) <= r) cells.push(i * this.nz + k)
    return cells
  }

  /**
   * Water far from here runs in slow motion, which saves more than half of the work. A steady stream
   * looks the same. While the flow changes, the two paces disagree about the water that crosses the
   * border, so the balance of the whole stream is only exact without a focus.
   */
  focusOn(x: number | null): void { this.focus = x }

  private chooseColumns(): void {
    this.pass = (this.pass + 1) % this.far.every
    this.from = 0
    this.to = this.nx
    if (this.focus === null) return
    const middle = clamp(this.columnAt(this.focus), 0, this.nx - 1)
    const { last } = this.far
    const near = this.fullPaceAround(middle)
    const [up, down] = [this.pass === UPSTREAM ? last : near, this.pass === DOWNSTREAM ? last : near]
    this.from = this.to = middle
    while (this.from > 0 && middle - this.from < up && this.open[this.from - 1]) this.from--
    while (this.to < this.nx && this.to - middle < down && this.open[this.to]) this.to++
  }

  /** How many columns to both sides run at full pace. */
  private fullPaceAround(middle: number): number {
    const { least, distance, cells: most } = this.far
    let cells = 0
    for (let reach = 0; reach < distance; reach++) {
      cells += this.widthOf(middle - reach) + this.widthOf(middle + reach)
      if (cells > most && reach >= least) return reach
    }
    return distance
  }
  /** So many cells of a column can be wet. None outside of the grid. */
  private widthOf(i: number): number { return i >= 0 && i < this.nx ? Math.max(0, this.hi[i]! - this.lo[i]! + 1) : 0 }

  /** The outermost columns that move at all are fed by the discharge of the stream, as if the rest of it moved as well. */
  private isOuterPass(side: number): boolean { return this.focus !== null && this.pass === side }

  /** Advance by dt seconds with the given inflow in cubic metres per second. */
  step(dt: number, inflow: number): void {
    this.blockage.relax(BLOCKAGE_EASE)
    this.chooseColumns()
    const stable = (COURANT * this.cell) / Math.sqrt(G * Math.max(this.deepest, 0.05))
    const substeps = clamp(Math.ceil(dt / stable), 1, MAX_SUBSTEPS)
    const h = Math.min(dt / substeps, stable)
    this.lastOutflow = 0
    for (let n = 0; n < substeps; n++) this.substep(h, inflow)
    this.lastOutflow /= substeps * h
  }

  private substep(dt: number, inflow: number): void {
    this.addInflow(dt, inflow)
    this.takeTurns()
    this.updateFluxX(dt)
    this.updateFluxZ(dt)
    this.continueBelow()
    this.limitFluxes(dt)
    this.feedFromAbove(inflow)
    this.applyFluxes(dt)
  }

  /** Columns whose discharges were worked out in the last step. */
  get worked(): number { return this.turns }

  /** Something changed columns from..to from outside: they answer at once. */
  stir(from: number, to: number): void {
    this.stirred.fill(1, Math.max(0, from), to + 1)
    this.waited.fill(0, Math.max(0, from), to + 1)
  }

  /** Without a focus every column has its turn in every step. */
  private takeTurns(): void {
    const { nx, stirred, waited, due, from, focus } = this
    this.round = (this.round + 1) % STEADY_EVERY
    this.turns = 0
    let left = from > 0 ? stirred[from - 1]! : 0
    for (let i = from; i <= Math.min(nx - 1, this.to); i++) {
      const here = stirred[i]!
      const stirs = left + here + (i < nx - 1 ? stirred[i + 1]! : 0) > 0
      left = here
      const steps = waited[i]! + 1
      // The turns of neighbours are spread, or one step in four would have all the work. Columns far away only take part now and then.
      const isDue = focus === null || stirs || i % STEADY_EVERY === this.round || steps >= STEADY_EVERY
      due[i] = isDue ? steps : 0
      waited[i] = isDue ? 0 : steps
      if (!isDue) continue
      stirred[i] = 0
      if (i < this.to) this.turns++
    }
  }

  /** What leaves the last column is what came into it. */
  private continueBelow(): void {
    const { nz, qx, to } = this
    if (!this.isOuterPass(DOWNSTREAM) || to >= this.nx || to <= this.from + 1) return
    for (let k = 0; k < nz; k++) qx[to * nz + k] = qx[(to - 1) * nz + k]!
    this.faceLo[to] = this.faceLo[to - 1]!
    this.faceHi[to] = this.faceHi[to - 1]!
  }

  private feedFromAbove(inflow: number): void {
    const { nz, qx, depth, from } = this
    if (!this.isOuterPass(UPSTREAM) || from === 0 || this.sourceIsWithin(from, this.to)) return
    let sum = 0
    for (let k = this.lo[from]!; k <= this.hi[from]!; k++) sum += depth[from * nz + k]! ** (5 / 3)
    const share = sum > 0 && this.startsBelowSource(from) ? (inflow * this.carriedAt(from)) / (sum * this.cell) : 0
    qx.fill(0, from * nz, (from + 1) * nz)
    for (let k = this.lo[from]!; k <= this.hi[from]!; k++) qx[from * nz + k] = share * depth[from * nz + k]! ** (5 / 3)
    this.faceLo[from] = Math.min(this.faceLo[from]!, this.lo[from]!)
    this.faceHi[from] = Math.max(this.faceHi[from]!, this.hi[from]!)
  }

  private sourceIsWithin(from: number, to: number): boolean {
    const first = this.sourceCells[0]
    return first !== undefined && first >= from * this.nz && first < to * this.nz
  }

  private startsBelowSource(i: number): boolean { return !this.source || i > this.columnAt(this.source.x) }

  /** Share of the inflow that the stream itself brings to column i: the rest comes out of the springs further down. */
  private carriedAt(i: number): number { return this.springs.reduce((left, { x, share }) => (this.columnAt(x) >= i ? left - share : left), 1) }

  private addInflow(dt: number, inflow: number): void {
    if (inflow <= 0) return
    if (this.sourceCells.length > 0) this.pourInto(this.sourceCells, inflow * this.carriedAt(Math.floor(this.sourceCells[0]! / this.nz)) * dt)
    for (let n = 0; n < this.springs.length; n++) this.pourInto(this.springCells[n]!, inflow * this.springs[n]!.share * dt)
  }

  /** Only where the water moves at the moment. Cubic metres. */
  private pourInto(cells: readonly number[], volume: number): void {
    const { nz, cell } = this
    if (cells.length === 0 || cells[0]! < this.from * nz || cells[cells.length - 1]! >= this.to * nz) return
    const rise = volume / (cells.length * cell * cell)
    for (const c of cells) {
      this.depth[c] = this.depth[c]! + rise
      this.markWet(Math.floor(c / nz), c % nz)
    }
    this.totals = { ...this.totals, inflow: this.totals.inflow + volume }
  }

  private markWet(i: number, k: number): void {
    if (k - 1 < this.lo[i]!) this.lo[i] = Math.max(0, k - 1)
    if (k + 1 > this.hi[i]!) this.hi[i] = Math.min(this.nz - 1, k + 1)
  }

  private updateFluxX(dt: number): void {
    const { nx, nz: n, qx, before, beforeLeft, faceLo, faceHi, due, stirred } = this
    // The old values of the column on the left, if it had its turn just now. If not, they are still in their place.
    let [now, left, leftLo, leftHi, leftIsNew] = [before, beforeLeft, n, -1, false]
    for (let i = Math.max(1, this.from); i <= Math.min(nx - 1, this.to); i++) {
      const from = Math.min(this.lo[i - 1]!, this.lo[i]!)
      const to = Math.max(this.hi[i - 1]!, this.hi[i]!)
      const [oldLo, oldHi] = [faceLo[i]!, faceHi[i]!]
      const isNew = due[i]! > 0 || from !== oldLo || to !== oldHi
      if (isNew) {
        for (let k = oldLo; k <= oldHi; k++) now[k] = qx[i * n + k]!
        const f = i * n + from
        const row = { count: to - from + 1, q: qx, at: f, a: f - n, b: f, old: now, oldAt: from, left: leftIsNew ? left : qx, leftAt: leftIsNew ? from : f - n, right: qx, rightAt: f + n }
        if (updateFaces(this, row, dt, Math.max(1, due[i]!))) stirred[i] = 1
        // Faces that left the wet range must not keep an old discharge.
        for (let k = oldLo; k < Math.min(from, oldHi + 1); k++) qx[i * n + k] = 0
        for (let k = Math.max(to + 1, oldLo); k <= oldHi; k++) qx[i * n + k] = 0
        faceLo[i] = from
        faceHi[i] = to
      }
      if (leftIsNew) for (let k = leftLo; k <= leftHi; k++) left[k] = 0
      if (isNew) [now, left, leftLo, leftHi] = [left, now, oldLo, oldHi]
      leftIsNew = isNew
    }
    if (leftIsNew) for (let k = leftLo; k <= leftHi; k++) left[k] = 0
    if (!this.closed && this.to === nx) this.updateOutlet()
  }

  /** Free outflow over the last column. */
  private updateOutlet(): void {
    const { nx, nz, qx, depth } = this
    for (let k = 0; k < nz; k++) {
      const h = depth[(nx - 1) * nz + k]!
      qx[nx * nz + k] = h > FILM ? h * Math.min(1.2, (h ** (2 / 3) * 0.1) / Math.sqrt(this.manning2)) : 0
    }
  }

  private updateFluxZ(dt: number): void {
    const { nz, qz, across: old, due, stirred } = this
    for (let i = this.from; i < this.to; i++) {
      if (due[i] === 0) continue
      const base = i * (nz + 1)
      const from = Math.max(1, this.lo[i]!)
      const to = Math.min(nz - 1, this.hi[i]! + 1)
      for (let k = from - 1; k <= to + 1; k++) old[k] = qz[base + k]!
      if (updateFacesAlong(this, { count: to - from + 1, q: qz, at: base + from, b: i * nz + from, old, oldAt: from }, dt, due[i]!)) stirred[i] = 1
    }
  }

  /** No cell may give away more water than it holds: this is what keeps mass exact. */
  private limitFluxes(dt: number): void {
    const { nx, nz, qx, qz, give, short } = this
    // One column more on each side: their water also limits the faces at the edge of the pass.
    for (let i = Math.max(0, this.from - 1); i < Math.min(nx, this.to + 1); i++) short[i] = this.findShortage(i, dt) ? 1 : 0
    for (let i = Math.max(1, this.from); i <= this.to; i++) {
      if (short[i - 1] === 0 && (i === nx || short[i] === 0)) continue
      const from = Math.min(this.lo[i - 1]!, i < nx ? this.lo[i]! : nz)
      const to = Math.max(this.hi[i - 1]!, i < nx ? this.hi[i]! : -1)
      for (let k = from; k <= to; k++) {
        const f = i * nz + k
        const q = qx[f]!
        if (q !== 0) qx[f] = q * give[q > 0 ? f - nz : f]!
      }
    }
    for (let i = this.from; i < this.to; i++) {
      if (short[i] === 0) continue
      for (let k = Math.max(1, this.lo[i]!); k <= Math.min(nz - 1, this.hi[i]! + 1); k++) {
        const f = i * (nz + 1) + k
        const q = qz[f]!
        if (q !== 0) qz[f] = q * give[i * nz + (q > 0 ? k - 1 : k)]!
      }
    }
  }

  /** Work out which share of its discharges each cell of a column can really give. Returns whether any has too little. */
  private findShortage(i: number, dt: number): boolean {
    const { nz, qx, qz, give, depth } = this
    // Half, because x + |x| is twice the positive part of x.
    const s = (dt / this.cell) * 0.5
    let isShort = false
    for (let k = this.lo[i]!; k <= this.hi[i]!; k++) {
      const c = i * nz + k
      const z = i * (nz + 1) + k
      const up = qx[c]!
      const down = qx[c + nz]!
      const before = qz[z]!
      const after = qz[z + 1]!
      const out = (down + Math.abs(down) + Math.abs(up) - up + after + Math.abs(after) + Math.abs(before) - before) * s
      const has = depth[c]!
      if (out > has) isShort = true
      give[c] = out > has ? has / out : 1
    }
    return isShort
  }

  private applyFluxes(dt: number): void {
    const { nx, nz, qx, qz, depth, lo, hi } = this
    const s = dt / this.cell
    const area = this.cell * this.cell
    let deepest = 0
    let seeped = 0
    for (let i = this.from; i < this.to; i++) {
      // Neighbour columns may push water into cells outside this column's old range.
      const from = Math.max(0, Math.min(lo[i]!, i > 0 ? lo[i - 1]! : nz, i < nx - 1 ? lo[i + 1]! : nz))
      const to = Math.min(nz - 1, Math.max(hi[i]!, i > 0 ? hi[i - 1]! : -1, i < nx - 1 ? hi[i + 1]! : -1))
      for (let k = from; k <= to; k++) {
        const c = i * nz + k
        const z = i * (nz + 1) + k
        let d = depth[c]! + (qx[c]! - qx[c + nz]! + qz[z]! - qz[z + 1]!) * s
        if (d < 0) d = 0
        else if (d > 0 && d < 0.004 && this.seepage > 0) {
          const loss = Math.min(d, this.seepage * dt)
          d -= loss
          seeped += loss * area
        }
        depth[c] = d
        if (d > deepest) deepest = d
      }
    }
    let outflow = 0
    if (!this.closed && this.to === nx) for (let k = 0; k < nz; k++) outflow += qx[nx * nz + k]! * dt * this.cell
    this.lastOutflow += outflow
    this.totals = { ...this.totals, outflow: this.totals.outflow + outflow, seeped: this.totals.seeped + seeped }
    this.deepest = this.greatestDepth(deepest)
    this.shrinkRanges()
  }

  /** Only passes that reach far may lower it: the others do not see all of the water. */
  private greatestDepth(found: number): number {
    if (this.focus === null) return found
    if (this.pass !== UPSTREAM && this.pass !== DOWNSTREAM) return Math.max(this.deepest, found)
    this.deepestOf[this.pass === UPSTREAM ? 0 : 1] = found
    return Math.max(...this.deepestOf)
  }

  private shrinkRanges(): void {
    const { nx, nz, lo, hi, oldRanges: old } = this
    old.set(lo, 0)
    old.set(hi, nx)
    for (let i = this.from; i < this.to; i++) {
      const from = Math.max(0, Math.min(old[i]!, i > 0 ? old[i - 1]! : nz, i < nx - 1 ? old[i + 1]! : nz))
      const to = Math.min(nz - 1, Math.max(old[nx + i]!, i > 0 ? old[nx + i - 1]! : -1, i < nx - 1 ? old[nx + i + 1]! : -1))
      this.shrinkRange(i, from, to)
    }
  }

  /** The wet range of a column is somewhere in from..to. */
  private shrinkRange(i: number, from: number, to: number): void {
    const { nz, depth, lo, hi } = this
    let first = from
    let last = to
    // From both ends: the water in between, which is nearly all of it, need not be looked at.
    while (first <= to && depth[i * nz + first]! <= 0) first++
    while (last > first && depth[i * nz + last]! <= 0) last--
    lo[i] = first > to ? nz : Math.max(0, first - 1)
    hi[i] = first > to ? -1 : Math.min(nz - 1, last + 1)
    this.clearOutside(i, from, to)
  }

  /** Faces that left the wet range must not keep an old discharge. */
  private clearOutside(i: number, from: number, to: number): void {
    const { nz, qz } = this
    const base = i * (nz + 1)
    for (let k = from; k < Math.min(this.lo[i]!, to + 1); k++) qz[base + k] = 0
    for (let k = Math.max(this.hi[i]! + 2, from); k <= to + 1; k++) qz[base + k] = 0
  }

  // ---- standing water ----

  /**
   * Water that stands in these cells, with dry ground all around it, rests from now on. Waters close to each other have to
   * begin together: the wet range of one that is awake reaches into the columns beside it, and wakes what lies there.
   */
  rest(waters: readonly Int32Array[]): void {
    const { nx, nz, depth, qx, qz, give: kept } = this
    let [first, last] = [nx, -1]
    // Hidden for a moment, so that the ranges are drawn around what is left.
    for (const cells of waters) for (const c of cells) {
      const i = Math.floor(c / nz)
      kept[c] = depth[c]!
      depth[c] = 0
      qx[c] = qx[c + nz] = qz[c + i] = qz[c + i + 1] = 0
      if (i < first) first = i
      if (i > last) last = i
    }
    for (let i = Math.max(0, first - 1); i <= Math.min(nx - 1, last + 1); i++) this.shrinkRange(i, this.lo[i]!, this.hi[i]!)
    for (const cells of waters) for (const c of cells) depth[c] = kept[c]!
  }

  /** Something touches the water in these cells: it moves again. */
  wake(cells: Int32Array): void {
    const { nz, depth } = this
    for (const c of cells) {
      if (depth[c]! <= 0) continue
      const i = Math.floor(c / nz)
      this.markWet(i, c - i * nz)
      this.stir(i, i)
      this.deepest = Math.max(this.deepest, depth[c]!)
    }
  }

  /** Whether the solver looks at any of the rows from..to of column i. */
  isAwake(i: number, from: number, to: number): boolean { return this.lo[i]! <= to && this.hi[i]! >= from }

  /** Whether the water of these cells stands still and keeps to itself: whatever is as high as the brim is no part of it, and has to be dry. */
  isCalm(cells: Int32Array, brim: number): boolean {
    const { nz, bed, depth, qx, qz } = this
    for (const c of cells) {
      const d = depth[c]!
      if (d <= CALM.thin) continue
      const z = c + Math.floor(c / nz)
      if (Math.abs(qx[c]!) + Math.abs(qx[c + nz]!) + Math.abs(qz[z]!) + Math.abs(qz[z + 1]!) > CALM.flow) return false
      const surface = bed[c]! + d
      if (!this.isLevelWith(surface, c - 1, brim) || !this.isLevelWith(surface, c + 1, brim) || !this.isLevelWith(surface, c - nz, brim) || !this.isLevelWith(surface, c + nz, brim)) return false
    }
    return true
  }

  private isLevelWith(surface: number, c: number, brim: number): boolean {
    const d = this.depth[c] ?? 0
    if (d <= CALM.thin) return true
    return this.bed[c]! < brim && Math.abs(this.bed[c]! + d - surface) < CALM.slope
  }

  /**
   * The water in a hollow rises or sinks toward `goal`, metres, by no more than `rise` and `sink`. The lowest cell comes first and
   * tells how high it stands now; -Infinity lets it dry up. What stands above the brim is left alone: the stream is in
   * the hollow, or it runs over by itself. Returns whether anything changed.
   */
  levelOut(cells: Int32Array, goal: number, brim: number, rise: number, sink: number): boolean {
    const { bed, depth } = this
    const now = bed[cells[0]!]! + depth[cells[0]!]!
    const level = now + clamp(goal - now, -sink, rise)
    let [added, lost] = [0, 0]
    for (const c of cells) {
      const d = depth[c]!
      const surface = bed[c]! + d
      if (d > 0 ? surface > brim + CALM.over : surface >= level) continue
      const next = Math.max(0, d + clamp(level - surface, -sink, rise))
      depth[c] = next
      const by = depth[c]! - d
      if (by > 0) added += by
      else lost -= by
    }
    const area = this.cell * this.cell
    this.totals = { ...this.totals, inflow: this.totals.inflow + added * area, seeped: this.totals.seeped + lost * area }
    return added + lost > 0
  }

  // ---- outside world ----

  /** Put these things in the way of the water, in place of all that were there before. */
  place(obstacles: readonly Obstacle[]): void { this.blockage.place(obstacles) }

  /** The same for one thing that is told cell by cell. */
  setBlockage(fill: (add: AddBlockage) => void): void {
    const cells: BlockedCell[] = []
    fill((...cell) => { cells.push(cell) })
    this.place([{ cells, solidity: 1 }])
  }

  /** Fill every connected cell up to a flat level (used for tests and quick starts). */
  fillTo(level: number): void {
    for (let i = 0; i < this.nx; i++) for (let k = 0; k < this.nz; k++) {
      const c = i * this.nz + k
      const d = Math.max(0, level - this.bed[c]!)
      this.depth[c] = d
      this.deepest = Math.max(this.deepest, d)
      if (d > 0) this.markWet(i, k)
    }
  }

  /** Put water into one cell. Counts as inflow in the budget. */
  addWater(c: number, depth: number): void {
    if (!(depth > 0)) return
    this.depth[c] = this.depth[c]! + depth
    this.deepest = Math.max(this.deepest, this.depth[c]!)
    const i = Math.floor(c / this.nz)
    this.markWet(i, c % this.nz)
    this.stir(i, i)
    this.totals = { ...this.totals, inflow: this.totals.inflow + depth * this.cell * this.cell }
  }

  /** Whether the water of column i moves at all: with a focus, only what is close to it does. */
  isMoving(i: number): boolean {
    return this.focus === null || Math.abs(i - this.columnAt(this.focus)) < this.far.last
  }

  /**
   * Columns first..last follow a change of the flow at once. By itself the change would travel from the
   * source at walking pace. `changeOf` returns null for columns that stay as they are.
   */
  scaleFlow(first: number, last: number, changeOf: (i: number) => FlowChange | null): void {
    const { nz, depth, qx, qz } = this
    let added = 0
    for (let i = first; i <= last; i++) {
      const change = changeOf(i)
      if (!change) continue
      this.stir(i, i)
      const { ratio, lift, shore: [from, to] } = change
      for (let k = this.lo[i]!; k <= this.hi[i]!; k++) {
        const c = i * nz + k
        const d = depth[c]!
        if (d > FILM) {
          // Thin water shrinks in proportion, so that nothing runs dry. Puddles beside the stream do not rise with it.
          const next = lift < 0 ? Math.max(d + lift, d * Math.min(1, ratio)) : k >= from && k <= to ? d + lift : d
          depth[c] = next
          added += next - d
          this.deepest = Math.max(this.deepest, next)
        }
        qx[c] = qx[c]! * ratio
        qz[i * (nz + 1) + k] = qz[i * (nz + 1) + k]! * ratio
      }
    }
    const volume = added * this.cell * this.cell
    this.totals = { ...this.totals, inflow: this.totals.inflow + volume }
  }

  /** Water passing by, m3/s. */
  dischargeAt(x: number): number {
    const i = clamp(this.columnAt(x), 0, this.nx)
    let sum = 0
    for (let k = 0; k < this.nz; k++) sum += this.qx[i * this.nz + k]!
    return sum * this.cell
  }

  /** Push water outward from a point, as a rock does on impact. Moves water, adds none. Water that rested there wakes. */
  disturb(x: number, z: number, radius: number, amount: number): void {
    if (!(amount > 0)) return
    const r = Math.ceil(radius / this.cell) + 1
    const ci = this.columnAt(x)
    const ck = this.rowAt(z)
    this.stir(ci - r, ci + r)
    let taken = 0
    const rim: number[] = []
    for (let i = Math.max(1, ci - r); i <= Math.min(this.nx - 2, ci + r); i++) {
      for (let k = Math.max(1, ck - r); k <= Math.min(this.nz - 2, ck + r); k++) {
        const c = i * this.nz + k
        const d = this.depth[c]!
        if (d < 0.01) continue
        const distance = Math.hypot(i - ci, k - ck) * this.cell
        if (distance < radius * 1.2) this.markWet(i, k)
        if (distance < radius * 0.6) {
          const grab = Math.min(d * 0.7, amount)
          this.depth[c] = d - grab
          taken += grab
        } else if (distance < radius * 1.2) rim.push(c)
      }
    }
    if (rim.length === 0) {
      if (taken > 0) this.depth[ci * this.nz + ck] = this.depth[ci * this.nz + ck]! + taken
      return
    }
    for (const c of rim) this.depth[c] = this.depth[c]! + taken / rim.length
  }

  columnAt(x: number): number { return Math.floor((x - this.minX) / this.cell) }
  rowAt(z: number): number { return Math.floor((z - this.minZ) / this.cell) }

  indexAt(x: number, z: number): number {
    const i = this.columnAt(x)
    const k = this.rowAt(z)
    return i < 0 || k < 0 || i >= this.nx || k >= this.nz ? -1 : i * this.nz + k
  }

  depthAt(x: number, z: number): number {
    const c = this.indexAt(x, z)
    return c < 0 ? 0 : this.depth[c]!
  }

  /** Water surface height, or null on dry ground. */
  surfaceAt(x: number, z: number): number | null {
    const c = this.indexAt(x, z)
    return c < 0 || this.depth[c]! < 0.003 ? null : this.bed[c]! + this.depth[c]!
  }

  /** Mean flow velocity of cell c, written into out as [vx, vz]. */
  cellVelocity(c: number, out: Float32Array | number[]): void {
    const d = this.depth[c]!
    if (d < 0.002) {
      out[0] = out[1] = 0
      return
    }
    const i = Math.floor(c / this.nz)
    const z = i * (this.nz + 1) + (c - i * this.nz)
    const h = 0.5 / Math.max(d, 0.008)
    out[0] = clamp((this.qx[c]! + this.qx[c + this.nz]!) * h, -FASTEST, FASTEST)
    out[1] = clamp((this.qz[z]! + this.qz[z + 1]!) * h, -FASTEST, FASTEST)
  }

  /** The same for cells from..to of column i, x and z in turn from the start of `out`. */
  columnVelocity(i: number, from: number, to: number, out: Float32Array): void {
    const { nz, depth, qx, qz } = this
    for (let k = from, at = 0; k <= to; k++, at += 2) {
      const c = i * nz + k
      const z = i * (nz + 1) + k
      const d = depth[c]!
      const h = d < 0.002 ? 0 : 0.5 / (d > 0.008 ? d : 0.008)
      const vx = (qx[c]! + qx[c + nz]!) * h
      const vz = (qz[z]! + qz[z + 1]!) * h
      out[at] = vx > FASTEST ? FASTEST : vx < -FASTEST ? -FASTEST : vx
      out[at + 1] = vz > FASTEST ? FASTEST : vz < -FASTEST ? -FASTEST : vz
    }
  }

  velocityAt(x: number, z: number): { readonly x: number; readonly z: number } {
    const c = this.indexAt(x, z)
    if (c < 0) return { x: 0, z: 0 }
    const out = [0, 0]
    this.cellVelocity(c, out)
    return { x: out[0]!, z: out[1]! }
  }

  volume(): number {
    let sum = 0
    for (const d of this.depth) sum += d
    return sum * this.cell * this.cell
  }

  maxSpeed(): number {
    const out = [0, 0]
    let max = 0
    for (let c = 0; c < this.depth.length; c++) {
      if (this.depth[c]! < 0.005) continue
      this.cellVelocity(c, out)
      max = Math.max(max, Math.hypot(out[0]!, out[1]!))
    }
    return max
  }

  budget(): { readonly inflow: number; readonly outflow: number; readonly seeped: number } { return this.totals }
  /** Average outflow over the last step, m3/s. */
  outflowRate(): number { return this.lastOutflow }
}
