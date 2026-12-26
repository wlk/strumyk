import { clamp } from '../core/math'
import { Blockage, type AddBlockage } from './blockage'

const G = 9.81
/** Thinner films do not flow. */
const FILM = 0.0008
const FROUDE_CAP = 1.35
const THETA = 0.85
const COURANT = 0.65
const MAX_SUBSTEPS = 6
/** With a focus set, columns further away than this take only every n-th step: metres and n. */
const FAR = { distance: 48, every: 4 } as const
/** Fraction of the way blockages move to their target per step. */
const BLOCKAGE_EASE = 0.12

const bits = new Float32Array(1)
const raw = new Int32Array(bits.buffer)
/** Cube root from the float's exponent plus two Newton steps: much faster than Math.cbrt, error below 0.1 %. */
export const cubeRoot = (x: number): number => {
  bits[0] = x
  raw[0] = raw[0]! / 3 + 709_921_077
  let y = bits[0]
  y = (2 * y + x / (y * y)) / 3
  return (2 * y + x / (y * y)) / 3
}

export interface WaterSimOptions {
  readonly nx: number
  readonly nz: number
  readonly cell: number
  readonly minX: number
  readonly minZ: number
  readonly bed: (x: number, z: number) => number
  /** Manning roughness of a natural stream bed. */
  readonly manning?: number
  /** Loss of very thin films into the ground, m/s. */
  readonly seepage?: number
  /** No source and no outflow. */
  readonly closed?: boolean
}

/**
 * Shallow water on a regular grid, local-inertial scheme (Bates et al. 2010, de Almeida 2012).
 * Water really piles up behind blocked cells and spills over when it rises above them.
 * Buffers are updated in place: this runs 60 times a second.
 *
 * Cells are stored x-major: index = i * nz + k.
 */
export class WaterSim {
  readonly nx: number
  readonly nz: number
  readonly cell: number
  readonly minX: number
  readonly minZ: number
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
  private readonly give: Float32Array
  /** Scratch copy of lo and hi while they are rebuilt. */
  private readonly oldRanges: Int16Array
  private readonly sourceCells: readonly number[]
  private readonly manning2: number
  private readonly seepage: number
  private readonly closed: boolean
  private deepest = 0.1
  /** Columns from..to-1 are part of the current pass. */
  private from = 0
  private to = 0
  private focus: number | null = null
  private pass = 0
  private totals = { inflow: 0, outflow: 0, seeped: 0 }
  private lastOutflow = 0

  constructor(options: WaterSimOptions) {
    const { nx, nz, cell, minX, minZ } = options
    this.nx = nx
    this.nz = nz
    this.cell = cell
    this.minX = minX
    this.minZ = minZ
    this.manning2 = (options.manning ?? 0.045) ** 2
    this.seepage = options.seepage ?? 4e-5
    this.closed = options.closed ?? false
    const count = nx * nz
    this.bed = new Float32Array(count)
    this.depth = new Float32Array(count)
    this.give = new Float32Array(count)
    this.qx = new Float32Array((nx + 1) * nz)
    this.qz = new Float32Array(nx * (nz + 1))
    this.faceLo = new Int16Array(nx + 1).fill(nz)
    this.faceHi = new Int16Array(nx + 1).fill(-1)
    this.before = new Float32Array(nz)
    this.beforeLeft = new Float32Array(nz)
    this.oldRanges = new Int16Array(nx * 2)
    this.lo = new Int16Array(nx).fill(nz)
    this.hi = new Int16Array(nx).fill(-1)
    this.blockage = new Blockage(count, nz, nx)
    for (let i = 0; i < nx; i++) for (let k = 0; k < nz; k++) {
      this.bed[i * nz + k] = options.bed(minX + (i + 0.5) * cell, minZ + (k + 0.5) * cell)
    }
    this.sourceCells = this.closed ? [] : this.findSourceCells()
  }

  /** The lowest cells of the first columns receive the inflow. */
  private findSourceCells(): readonly number[] {
    const cells: number[] = []
    for (let i = 1; i < 4; i++) {
      const row = Array.from({ length: this.nz }, (_, k) => i * this.nz + k)
      const lowest = Math.min(...row.map((c) => this.bed[c]!))
      cells.push(...row.filter((c) => this.bed[c]! < lowest + 0.05))
    }
    return cells
  }

  /**
   * Water far from here runs in slow motion, which saves more than half of the work. A steady stream
   * looks the same. While the flow changes, the two paces disagree about the water that crosses the
   * border, so the balance of the whole stream is only exact without a focus.
   */
  focusOn(x: number | null): void { this.focus = x }

  private chooseColumns(): void {
    this.pass = (this.pass + 1) % FAR.every
    this.from = 0
    this.to = this.nx
    if (this.focus === null || this.pass === 0) return
    const reach = Math.round(FAR.distance / this.cell)
    const middle = this.columnAt(this.focus)
    this.from = clamp(middle - reach, 0, this.nx)
    this.to = clamp(middle + reach, this.from, this.nx)
  }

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
    this.updateFluxX(dt)
    this.updateFluxZ(dt)
    this.limitFluxes(dt)
    this.applyFluxes(dt)
  }

  private addInflow(dt: number, inflow: number): void {
    if (this.sourceCells.length === 0 || inflow <= 0 || this.from > 0) return
    const rise = (inflow * dt) / (this.sourceCells.length * this.cell * this.cell)
    for (const c of this.sourceCells) {
      this.depth[c] = this.depth[c]! + rise
      this.markWet(Math.floor(c / this.nz), c % this.nz)
    }
    this.totals = { ...this.totals, inflow: this.totals.inflow + inflow * dt }
  }

  private markWet(i: number, k: number): void {
    if (k - 1 < this.lo[i]!) this.lo[i] = Math.max(0, k - 1)
    if (k + 1 > this.hi[i]!) this.hi[i] = Math.min(this.nz - 1, k + 1)
  }

  /** New discharge per metre across the face between cells a and b (positive a to b). */
  private flux(a: number, b: number, q: number, qSmooth: number, dt: number): number {
    const etaA = this.bed[a]! + this.depth[a]!
    const etaB = this.bed[b]! + this.depth[b]!
    const surface = Math.max(etaA, etaB)
    let hf = surface - Math.max(this.bed[a]!, this.bed[b]!)
    if (hf < FILM) return 0
    const slotA = this.blockage.slotOf[a]!
    const slotB = this.blockage.slotOf[b]!
    if (slotA >= 0) hf = Math.min(hf, this.blockage.openHeight(slotA, surface - this.bed[a]!))
    if (slotB >= 0) hf = Math.min(hf, this.blockage.openHeight(slotB, surface - this.bed[b]!))
    if (hf < FILM * 0.25) return 0
    const slope = (etaB - etaA) / this.cell
    const friction = (G * dt * this.manning2 * Math.abs(q)) / (hf * hf * cubeRoot(hf))
    const next = (qSmooth - G * hf * dt * slope) / (1 + friction)
    const cap = hf * FROUDE_CAP * Math.sqrt(G * hf)
    return next > cap ? cap : next < -cap ? -cap : next
  }

  private updateFluxX(dt: number): void {
    const { nx, nz: n, qx, before, beforeLeft, faceLo, faceHi } = this
    const first = Math.max(1, this.from)
    // Old values of the column on the left; the first one is not touched in this pass.
    let [leftLo, leftHi] = [n, -1]
    if (first > 1) {
      [leftLo, leftHi] = [faceLo[first - 1]!, faceHi[first - 1]!]
      for (let k = leftLo; k <= leftHi; k++) beforeLeft[k] = qx[(first - 1) * n + k]!
    }
    let [now, left] = [before, beforeLeft]
    for (let i = first; i <= Math.min(nx - 1, this.to); i++) {
      const from = Math.min(this.lo[i - 1]!, this.lo[i]!)
      const to = Math.max(this.hi[i - 1]!, this.hi[i]!)
      const [oldLo, oldHi] = [faceLo[i]!, faceHi[i]!]
      for (let k = oldLo; k <= oldHi; k++) now[k] = qx[i * n + k]!
      for (let k = from; k <= to; k++) {
        const f = i * n + k
        const q = now[k]!
        qx[f] = this.flux(f - n, f, q, THETA * q + (1 - THETA) * 0.5 * (left[k]! + qx[f + n]!), dt)
      }
      // Faces that left the wet range must not keep an old discharge.
      for (let k = oldLo; k < Math.min(from, oldHi + 1); k++) qx[i * n + k] = 0
      for (let k = Math.max(to + 1, oldLo); k <= oldHi; k++) qx[i * n + k] = 0
      faceLo[i] = from
      faceHi[i] = to
      for (let k = leftLo; k <= leftHi; k++) left[k] = 0
      ;[now, left, leftLo, leftHi] = [left, now, oldLo, oldHi]
    }
    for (let k = leftLo; k <= leftHi; k++) left[k] = 0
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
    const { nz, qz } = this
    for (let i = this.from; i < this.to; i++) {
      const base = i * (nz + 1)
      const cells = i * nz
      const from = Math.max(1, this.lo[i]!)
      let left = qz[base + from - 1]!
      for (let k = from; k <= Math.min(nz - 1, this.hi[i]! + 1); k++) {
        const f = base + k
        const q = qz[f]!
        qz[f] = this.flux(cells + k - 1, cells + k, q, THETA * q + (1 - THETA) * 0.5 * (left + qz[f + 1]!), dt)
        left = q
      }
    }
  }

  /** No cell may give away more water than it holds: this is what keeps mass exact. */
  private limitFluxes(dt: number): void {
    const { nx, nz, qx, qz, give, depth } = this
    const s = dt / this.cell
    // One column more on each side: their water also limits the faces at the edge of the pass.
    for (let i = Math.max(0, this.from - 1); i < Math.min(nx, this.to + 1); i++) {
      for (let k = this.lo[i]!; k <= this.hi[i]!; k++) {
        const c = i * nz + k
        const z = i * (nz + 1) + k
        const out = (Math.max(0, qx[c + nz]!) + Math.max(0, -qx[c]!) + Math.max(0, qz[z + 1]!) + Math.max(0, -qz[z]!)) * s
        give[c] = out > depth[c]! ? depth[c]! / out : 1
      }
    }
    for (let i = Math.max(1, this.from); i <= this.to; i++) {
      const from = Math.min(this.lo[i - 1]!, i < nx ? this.lo[i]! : nz)
      const to = Math.max(this.hi[i - 1]!, i < nx ? this.hi[i]! : -1)
      for (let k = from; k <= to; k++) {
        const f = i * nz + k
        const q = qx[f]!
        if (q !== 0) qx[f] = q * give[q > 0 ? f - nz : f]!
      }
    }
    for (let i = this.from; i < this.to; i++) {
      for (let k = Math.max(1, this.lo[i]!); k <= Math.min(nz - 1, this.hi[i]! + 1); k++) {
        const f = i * (nz + 1) + k
        const q = qz[f]!
        if (q !== 0) qz[f] = q * give[i * nz + (q > 0 ? k - 1 : k)]!
      }
    }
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
    // Only a pass over all columns may lower the greatest depth.
    this.deepest = this.to - this.from === nx ? deepest : Math.max(this.deepest, deepest)
    this.shrinkRanges()
  }

  private shrinkRanges(): void {
    const { nx, nz, depth, lo, hi, oldRanges: old } = this
    old.set(lo, 0)
    old.set(hi, nx)
    for (let i = this.from; i < this.to; i++) {
      const from = Math.max(0, Math.min(old[i]!, i > 0 ? old[i - 1]! : nz, i < nx - 1 ? old[i + 1]! : nz))
      const to = Math.min(nz - 1, Math.max(old[nx + i]!, i > 0 ? old[nx + i - 1]! : -1, i < nx - 1 ? old[nx + i + 1]! : -1))
      let first = nz
      let last = -1
      for (let k = from; k <= to; k++) if (depth[i * nz + k]! > 0) {
        if (first === nz) first = k
        last = k
      }
      lo[i] = first === nz ? nz : Math.max(0, first - 1)
      hi[i] = last === -1 ? -1 : Math.min(nz - 1, last + 1)
      this.clearOutside(i, from, to)
    }
  }

  /** Faces that left the wet range must not keep an old discharge. */
  private clearOutside(i: number, from: number, to: number): void {
    const { nz, qz } = this
    const base = i * (nz + 1)
    for (let k = from; k < Math.min(this.lo[i]!, to + 1); k++) qz[base + k] = 0
    for (let k = Math.max(this.hi[i]! + 2, from); k <= to + 1; k++) qz[base + k] = 0
  }

  // ---- outside world ----

  setBlockage(fill: (add: AddBlockage) => void): void {
    this.blockage.rebuild(fill)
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
    this.markWet(Math.floor(c / this.nz), c % this.nz)
    this.totals = { ...this.totals, inflow: this.totals.inflow + depth * this.cell * this.cell }
  }

  /**
   * The whole stream follows a change of its flow at once. By itself the change would travel from the
   * source at walking pace. `rise` tells how much higher the water of a column stands afterwards.
   */
  scaleFlow(ratio: number, rise: (i: number) => number, shore: (i: number) => readonly [k0: number, k1: number]): void {
    const { nx, nz, depth, qx, qz } = this
    let added = 0
    for (let i = 0; i < nx; i++) {
      const lift = rise(i)
      const [from, to] = shore(i)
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

  /** Push water outward from a point, as a rock does on impact. Moves water, adds none. */
  disturb(x: number, z: number, radius: number, amount: number): void {
    if (!(amount > 0)) return
    const r = Math.ceil(radius / this.cell) + 1
    const ci = this.columnAt(x)
    const ck = this.rowAt(z)
    let taken = 0
    const rim: number[] = []
    for (let i = Math.max(1, ci - r); i <= Math.min(this.nx - 2, ci + r); i++) {
      for (let k = Math.max(1, ck - r); k <= Math.min(this.nz - 2, ck + r); k++) {
        const c = i * this.nz + k
        const d = this.depth[c]!
        if (d < 0.01) continue
        const distance = Math.hypot(i - ci, k - ck) * this.cell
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
    out[0] = clamp((this.qx[c]! + this.qx[c + this.nz]!) * h, -2.5, 2.5)
    out[1] = clamp((this.qz[z]! + this.qz[z + 1]!) * h, -2.5, 2.5)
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
