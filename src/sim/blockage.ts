/** Vertical resolution of blocked space above the bed. */
export const BIN_HEIGHT = 0.05
export const BINS = 20
/** Whatever begins higher than this above the bed is out of reach for the water, metres. */
const HIGHEST = BINS * BIN_HEIGHT
/** Cells that can be blocked at the same time, limited by the 16 bit slot table. */
export const MAX_SLOTS = 32_000

const NONE = -1

/** What something blocks of the water column in cell (i, k): between which heights above the bed, metres, and how tightly, 0..1. */
export type BlockedCell = readonly [i: number, k: number, bottom: number, top: number, solidity: number]
export type AddBlockage = (...cell: BlockedCell) => void

/** Something in the way of the water. It is never changed: when it moves or becomes tighter, another one takes its place. */
export interface Obstacle {
  readonly cells: readonly BlockedCell[]
  /** How tight it is as a whole, 0..1: a factor for all of its cells. */
  readonly solidity: number
}

/**
 * How much of each water column is blocked by rocks and wood, per 5 cm layer. Layers keep
 * gaps between stacked objects open, which one bottom/top pair per cell could not.
 * Values ease toward their targets so that a rolling rock does not make waves of its own.
 */
export class Blockage {
  readonly slotOf: Int16Array
  private readonly current = new Float32Array(MAX_SLOTS * BINS)
  private readonly target = new Float32Array(MAX_SLOTS * BINS)
  private readonly cellOf = new Int32Array(MAX_SLOTS).fill(NONE)
  private readonly free: number[] = Array.from({ length: MAX_SLOTS }, (_, i) => MAX_SLOTS - 1 - i)
  /** Slots that have not reached their target yet. */
  private readonly moving = new Set<number>()
  private obstacles: readonly Obstacle[] = []
  /** Slots whose target is being worked out, as a list and as a mark for each of them. Empty between two calls of `place`. */
  private readonly stale: number[] = []
  private readonly isStale = new Uint8Array(MAX_SLOTS)
  private missed = 0

  constructor(cells: number, private readonly nz: number, private readonly nx: number) {
    this.slotOf = new Int16Array(cells).fill(NONE)
  }

  get size(): number { return MAX_SLOTS - this.free.length }
  /** Cells that found no free slot in the last rebuild. Must stay 0, or dams would leak. */
  get overflow(): number { return this.missed }

  /**
   * Replace everything that is in the way. While the player walks, one stone comes and another one goes: only the cells of
   * those are worked out anew. The same object as before is the same obstacle.
   */
  place(obstacles: readonly Obstacle[]): void {
    const [before, now] = [new Set(this.obstacles), new Set(obstacles)]
    this.obstacles = obstacles
    this.missed = 0
    for (const gone of before) if (!now.has(gone)) this.leave(gone)
    for (const obstacle of now) this.enter(obstacle, !before.has(obstacle))
    if (this.stale.length === 0) return
    for (const obstacle of now) this.fill(obstacle)
    for (const slot of this.stale) {
      this.isStale[slot] = 0
      this.moving.add(slot)
    }
    this.stale.length = 0
  }

  private leave({ cells, solidity }: Obstacle): void {
    for (const cell of cells) {
      const c = this.indexOf(cell, solidity)
      if (c !== NONE && this.slotOf[c]! >= 0) this.renew(this.slotOf[c]!)
    }
  }

  /** Those that found no room the last time try it again. */
  private enter({ cells, solidity }: Obstacle, isNew: boolean): void {
    for (const cell of cells) {
      const c = this.indexOf(cell, solidity)
      if (c === NONE || (!isNew && this.slotOf[c]! >= 0)) continue
      const slot = this.slotFor(c)
      if (slot === NONE) this.missed++
      else this.renew(slot)
    }
  }

  private renew(slot: number): void {
    if (this.isStale[slot] === 1) return
    this.isStale[slot] = 1
    this.stale.push(slot)
    this.target.fill(0, slot * BINS, (slot + 1) * BINS)
  }

  private fill({ cells, solidity }: Obstacle): void {
    for (const cell of cells) {
      const c = this.indexOf(cell, solidity)
      const slot = c === NONE ? NONE : this.slotOf[c]!
      if (slot !== NONE && this.isStale[slot] === 1) this.addTo(slot, cell[2], cell[3], cell[4] * solidity)
    }
  }

  /** Where a cell is in the grid, NONE if it is outside or if nothing of it is in the way. */
  private indexOf(cell: BlockedCell, solidity: number): number {
    const [i, k, bottom, top] = [cell[0], cell[1], cell[2], cell[3]]
    if (i < 0 || k < 0 || i >= this.nx || k >= this.nz) return NONE
    return top <= 0 || top <= bottom || bottom >= HIGHEST || cell[4] * solidity <= 0 ? NONE : i * this.nz + k
  }

  private addTo(slot: number, bottom: number, top: number, solidity: number): void {
    const lo = Math.max(0, bottom / BIN_HEIGHT)
    const hi = Math.min(BINS, top / BIN_HEIGHT)
    for (let b = Math.floor(lo); b < hi; b++) {
      const covered = Math.min(hi, b + 1) - Math.max(lo, b)
      const at = slot * BINS + b
      this.target[at] = 1 - (1 - this.target[at]!) * (1 - Math.min(1, solidity) * covered)
    }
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
    if (slot === undefined) return NONE
    this.slotOf[cell] = slot
    this.cellOf[slot] = cell
    return slot
  }

  private release(slot: number): void {
    this.slotOf[this.cellOf[slot]!] = NONE
    this.cellOf[slot] = NONE
    this.free.push(slot)
  }
}
