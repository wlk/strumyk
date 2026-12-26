/** Vertical resolution of blocked space above the bed. */
export const BIN_HEIGHT = 0.05
export const BINS = 20
/** Cells that can be blocked at the same time, limited by the 16 bit slot table. */
export const MAX_SLOTS = 32_000

const NOTHING = -1
const FULL = -2

export type AddBlockage = (i: number, k: number, bottom: number, top: number, solidity: number) => void

/**
 * How much of each water column is blocked by rocks and wood, per 5 cm layer. Layers keep
 * gaps between stacked objects open, which one bottom/top pair per cell could not.
 * Values ease toward their targets so that a rolling rock does not make waves of its own.
 */
export class Blockage {
  readonly slotOf: Int16Array
  private readonly current = new Float32Array(MAX_SLOTS * BINS)
  private readonly target = new Float32Array(MAX_SLOTS * BINS)
  /** The part of the targets that logs and boulders make up, which never move. */
  private readonly fixed = new Float32Array(MAX_SLOTS * BINS)
  private readonly cellOf = new Int32Array(MAX_SLOTS).fill(-1)
  private readonly free: number[] = Array.from({ length: MAX_SLOTS }, (_, i) => MAX_SLOTS - 1 - i)
  private readonly active = new Set<number>()
  /** Slots that have not reached their target yet. */
  private readonly moving = new Set<number>()
  /** Slots whose target may differ from the fixed part. */
  private changed = new Set<number>()

  constructor(cells: number, private readonly nz: number, private readonly nx: number) {
    this.slotOf = new Int16Array(cells).fill(-1)
  }

  get size(): number { return this.active.size }
  /** Cells that found no free slot in the last rebuild. Must stay 0, or dams would leak. */
  private missed = 0
  private missedFixed = 0
  get overflow(): number { return this.missed + this.missedFixed }

  /** Replace what never moves. Takes effect with the next `rebuild`. */
  rebuildFixed(fill: (add: AddBlockage) => void): void {
    for (const slot of this.active) this.fixed.fill(0, slot * BINS, (slot + 1) * BINS)
    this.missedFixed = 0
    fill((i, k, bottom, top, solidity) => { if (this.addTo(this.fixed, i, k, bottom, top, solidity) === FULL) this.missedFixed++ })
    this.changed = new Set(this.active)
  }

  /** Replace what can move. `fill` reports objects as heights above the bed of cell (i, k). */
  rebuild(fill: (add: AddBlockage) => void): void {
    for (const slot of this.changed) {
      this.target.set(this.fixed.subarray(slot * BINS, (slot + 1) * BINS), slot * BINS)
      this.moving.add(slot)
    }
    this.changed.clear()
    this.missed = 0
    fill((i, k, bottom, top, solidity) => {
      const slot = this.addTo(this.target, i, k, bottom, top, solidity)
      if (slot === FULL) this.missed++
      if (slot < 0) return
      this.moving.add(slot)
      this.changed.add(slot)
    })
  }

  /** Returns the slot of the cell, NOTHING if there is nothing to add, FULL if no slot is left. */
  private addTo(layers: Float32Array, i: number, k: number, bottom: number, top: number, solidity: number): number {
    if (i < 0 || k < 0 || i >= this.nx || k >= this.nz || top <= 0 || top <= bottom || solidity <= 0) return NOTHING
    const slot = this.slotFor(i * this.nz + k)
    if (slot < 0) return FULL
    const lo = Math.max(0, bottom / BIN_HEIGHT)
    const hi = Math.min(BINS, top / BIN_HEIGHT)
    for (let b = Math.floor(lo); b < hi; b++) {
      const covered = Math.min(hi, b + 1) - Math.max(lo, b)
      const at = slot * BINS + b
      layers[at] = 1 - (1 - layers[at]!) * (1 - Math.min(1, solidity) * covered)
    }
    return slot
  }

  /** Move toward the targets and give back slots that became empty. */
  relax(amount: number): void {
    for (const slot of this.moving) {
      let alive = 0
      let settled = true
      for (let at = slot * BINS; at < (slot + 1) * BINS; at++) {
        const goal = this.target[at]!
        const next = this.current[at]! + (goal - this.current[at]!) * amount
        const arrived = Math.abs(goal - next) < 1e-3
        this.current[at] = arrived ? goal : next
        settled &&= arrived
        alive += this.current[at]! + goal
      }
      if (settled) this.moving.delete(slot)
      if (alive === 0) this.release(slot)
    }
  }

  /** Free height for flow in a column of the given water depth. */
  openHeight(slot: number, depth: number): number {
    let open = 0
    let left = depth
    for (let at = slot * BINS; at < (slot + 1) * BINS && left > 0; at++) {
      open += Math.min(left, BIN_HEIGHT) * (1 - this.current[at]!)
      left -= BIN_HEIGHT
    }
    return open + Math.max(0, left)
  }

  private slotFor(cell: number): number {
    const existing = this.slotOf[cell]!
    if (existing >= 0) return existing
    const slot = this.free.pop()
    if (slot === undefined) return -1
    this.slotOf[cell] = slot
    this.cellOf[slot] = cell
    this.active.add(slot)
    return slot
  }

  private release(slot: number): void {
    this.slotOf[this.cellOf[slot]!] = -1
    this.cellOf[slot] = -1
    this.active.delete(slot)
    this.changed.delete(slot)
    this.fixed.fill(0, slot * BINS, (slot + 1) * BINS)
    this.free.push(slot)
  }
}
