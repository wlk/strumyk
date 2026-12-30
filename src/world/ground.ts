import { clamp } from '../core/math'
import { noise2 } from '../core/noise'
import { eachInRuns, toRuns, type Runs } from '../core/runs'
import { lossRate } from './looseSoil'
import { isOnCliff } from './canyon'
import { bitten, CRUMBS, crumbled, piled, type CellAt } from './scoops'
import { WORLD } from './stream'
import { terrainHeight } from './terrain'

export const DIG = {
  radius: 0.32,
  /** Depth of one scoop in its middle, which differs a little from place to place. */
  scoop: 0.143,
  maxDepth: 0.9,
  maxHeight: 1.1,
} as const

/** Steepest slope of loose soil, rise per run, and how much more or less it is here and there: otherwise every deep hole would be a cone. Nowhere too steep for boots. */
const REPOSE = { mean: 1.08, uneven: 0.16 } as const
const SLUMP_PASSES = 14
/** Soil that finds no room in one cell looks for it in the others so many times. */
const ROUNDS = 4
const HEAP_RADIUS = 0.33
/** Water shallower than this takes nothing along, and listeners hear of the soil that moves in it when the change is `notable`, metres. */
const WASH = { depth: 0.01, notable: 0.003 } as const
/** What the water lets sink comes to lie this far around, metres. */
const LAID_RADIUS = 0.45
const EDGE = 4
const SETTLED = 1e-4
/** Saved changes are whole numbers of this many metres: nobody sees less, and finer numbers would fill the storage of the browser. */
export const SAVED_SOIL = 1e-3

/** Cells i0..i1 and k0..k1, inclusive. */
export interface Area { readonly i0: number; readonly i1: number; readonly k0: number; readonly k1: number }
/** What changed in some cells, metres: for players who share the ground. */
export interface GroundEdits { readonly cells: Uint32Array; readonly deltas: Float32Array }
/** Cells from one bank to the other. */
const ACROSS = Math.round((WORLD.halfZ * 2) / WORLD.cell)
/** Edits from somewhere else are announced in stretches of this many columns, so that one far cell does not rebuild the whole way. */
const STRETCH = 80
const stretchAt = (column: number): number => Math.floor(column / STRETCH)
/** How many stretches of the ground have to be built again for such edits, which is most of the work with them. */
export const stretchesOf = ({ cells }: GroundEdits): number => new Set(Array.from(cells, (cell) => stretchAt(Math.floor(cell / ACROSS)))).size
/**
 * How far beyond the limits of digging the ground may get through other players, metres. Two who dig at one spot in the
 * same moment each kept to the limit, and both scoops have to be gone for everybody. Further than this nobody is believed.
 */
const SHARED_SLACK = 0.5
const steepest = (i: number, k: number): number => REPOSE.mean * (1 + REPOSE.uneven * noise2(i, k))
const NO_AREA: Area = { i0: Infinity, i1: -1, k0: Infinity, k1: -1 }
const including = (area: Area, i: number, k: number): Area =>
  ({ i0: Math.min(area.i0, i), i1: Math.max(area.i1, i), k0: Math.min(area.k0, k), k1: Math.max(area.k1, k) })
/** The water in a cell, as the soil there feels it. `holds`: stones, wood or the bank keep it in its place. */
export interface Current { depth(c: number): number; speed(c: number): number; holds(c: number): boolean }
/** Soil that the water took out of a cell, cubic metres. */
export interface Washed { readonly cell: number; readonly volume: number }
/** What moved in a stretch without anybody being told, and how much at the spot that changed most, metres. */
interface Untold { readonly area: Area; readonly depth: number }

/**
 * The forest floor as it is now: the fixed terrain plus what the player dug out or heaped up.
 * One grid serves colliders, water and picture, so they can never disagree. Buffers are edited
 * in place; listeners hear which part changed. Cells are stored x-major like in the water.
 */
export class Ground {
  readonly cell = WORLD.cell
  readonly minX: number
  readonly minZ = -WORLD.halfZ
  readonly nx: number
  readonly nz = ACROSS
  private readonly firstColumn: number
  readonly base: Float32Array
  /** Metres above (+) or below (-) the original ground. */
  readonly change: Float32Array
  /** Columns whose original height is known. */
  private readonly known: Uint8Array
  private readonly heaped = new Set<number>()
  /** Columns in which somebody dug or heaped up soil. */
  private readonly touched: Uint8Array
  /** What the water did since the listeners last heard of it, by stretch: they need not follow every grain. */
  private readonly untold = new Map<number, Untold>()
  private readonly listeners = new Set<(area: Area) => void>()
  /** What cells were before this player changed them, since `takeEdits` was last called. */
  private readonly journal = new Map<number, number>()

  /** The whole stream is prepared piece by piece where it is needed, a shorter stretch at once. */
  constructor(stretch: { readonly minX: number; readonly maxX: number } = WORLD) {
    const { cell } = this
    this.minX = stretch.minX
    this.nx = Math.round((stretch.maxX - stretch.minX) / cell)
    this.firstColumn = Math.round(stretch.minX / cell)
    this.base = new Float32Array(this.nx * this.nz)
    this.change = new Float32Array(this.nx * this.nz)
    this.known = new Uint8Array(this.nx)
    this.touched = new Uint8Array(this.nx)
    if (stretch !== WORLD) this.prepare(0, this.nx)
  }

  /** Work out the heights of columns from..to-1, at most `most` of those still missing. Returns whether all are known. */
  prepare(from: number, to: number, most = Infinity): boolean {
    const { nz, cell, minX, minZ, base, known } = this
    let left = most
    for (let i = Math.max(0, from); i < Math.min(this.nx, to); i++) {
      if (known[i]) continue
      if (left-- <= 0) return false
      for (let k = 0; k < nz; k++) base[i * nz + k] = terrainHeight(minX + (i + 0.5) * cell, minZ + (k + 0.5) * cell)
      known[i] = 1
    }
    return true
  }

  /** Returns a function that ends the subscription. */
  onChange(listener: (area: Area) => void): () => void {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  cellHeight(c: number): number { return this.base[c]! + this.change[c]! }

  /** Smooth height; outside the grid the untouched terrain. */
  heightAt(x: number, z: number): number { return terrainHeight(x, z) + this.changeAt(x, z) }

  changeAt(x: number, z: number): number {
    const fi = (x - this.minX) / this.cell - 0.5
    const fk = (z - this.minZ) / this.cell - 0.5
    const i = Math.floor(fi)
    const k = Math.floor(fk)
    if (i < 0 || k < 0 || i >= this.nx - 1 || k >= this.nz - 1) return 0
    const [u, v, c] = [fi - i, fk - k, i * this.nz + k]
    const { change, nz } = this
    return (change[c]! * (1 - v) + change[c + 1]! * v) * (1 - u) + (change[c + nz]! * (1 - v) + change[c + nz + 1]! * v) * u
  }

  /**
   * The height between the cells of the grid, less than 2 cm from the exact one and twenty times faster: for leaves, which
   * are many. Where the grid is not prepared, the exact height.
   */
  nearHeight(x: number, z: number): number {
    const fi = (x - this.minX) / this.cell - 0.5
    const fk = (z - this.minZ) / this.cell - 0.5
    const i = Math.floor(fi)
    const k = Math.floor(fk)
    if (i < 0 || k < 0 || i >= this.nx - 1 || k >= this.nz - 1 || !this.known[i] || !this.known[i + 1]) return this.heightAt(x, z)
    const [u, v, c, d] = [fi - i, fk - k, i * this.nz + k, (i + 1) * this.nz + k]
    const { base, change } = this
    return ((base[c]! + change[c]!) * (1 - v) + (base[c + 1]! + change[c + 1]!) * v) * (1 - u) + ((base[d]! + change[d]!) * (1 - v) + (base[d + 1]! + change[d + 1]!) * v) * u
  }

  /** Whether the shovel can work here: not at the very edge of the grid, and not in rock. */
  canChange(x: number, z: number): boolean { return this.areaAround(x, z, HEAP_RADIUS) !== null && !isOnCliff(x, z, HEAP_RADIUS) }

  private areaAround(x: number, z: number, radius: number): Area | null {
    const { cell, nx, nz } = this
    const area = {
      i0: Math.floor((x - radius - this.minX) / cell), i1: Math.floor((x + radius - this.minX) / cell),
      k0: Math.floor((z - radius - this.minZ) / cell), k1: Math.floor((z + radius - this.minZ) / cell),
    }
    return area.i0 < EDGE || area.k0 < EDGE || area.i1 >= nx - EDGE || area.k1 >= nz - EDGE ? null : area
  }

  /** Bowl-shaped weight, 1 in the middle and 0 at the rim. */
  private bowl(i: number, k: number, x: number, z: number, radius: number): number {
    const dx = this.minX + (i + 0.5) * this.cell - x
    const dz = this.minZ + (k + 0.5) * this.cell - z
    return Math.max(0, 1 - (dx * dx + dz * dz) / (radius * radius)) ** 1.4
  }

  private seenFrom(x: number, z: number, radius: number, i: number, k: number, change: number): CellAt {
    const [dx, dz] = [this.minX + (i + 0.5) * this.cell - x, this.minZ + (k + 0.5) * this.cell - z]
    return { i: i + this.firstColumn, k, far: Math.hypot(dx, dz) / radius, change }
  }
  /** The column of a cell, counted the same way however much of the stream this ground covers. */
  private column(c: number): number { return Math.floor(c / this.nz) + this.firstColumn }

  /** Take one scoop out. Some crumbs of it stay behind around the hole. Returns the volume of the rest in cubic metres. */
  dig(x: number, z: number): number {
    const { radius, scoop, maxDepth } = DIG
    const area = this.areaAround(x, z, radius)
    if (!area) return 0
    const removed = -this.edit(area, (i, k, now) => Math.min(now, Math.max(-maxDepth, now - scoop * bitten(this.seenFrom(x, z, radius, i, k, now)))))
    const strewn = this.strew(x, z, radius, removed)
    this.settle(area)
    return removed - strewn
  }

  /** Soil comes to lie around a spot, by the weight of each cell and not higher than `most`. Returns how much found room. */
  private spread(x: number, z: number, radius: number, volume: number, weight: (i: number, k: number, now: number) => number, most: number): number {
    const area = this.areaAround(x, z, radius)
    if (!area || volume <= 0) return 0
    let left = volume
    // Some cells are full before the others, so a few rounds spread the rest over the lower ones.
    for (let round = 0; round < ROUNDS && left > volume * 1e-7; round++) {
      let share = 0
      this.each(area, (i, k, c) => { if (this.change[c]! < most) share += weight(i, k, this.change[c]!) })
      if (share <= 0) break
      const lift = left / (share * this.cell * this.cell)
      left -= this.edit(area, (i, k, now) => Math.max(now, Math.min(most, now + lift * weight(i, k, now))))
    }
    return volume - left
  }

  /** Put soil down. Some crumbs of it roll away from the heap. Returns how much found room. */
  heap(x: number, z: number, volume: number): number {
    const area = this.areaAround(x, z, HEAP_RADIUS)
    if (!area || volume <= 0) return 0
    const pile = (soil: number): number => this.spread(x, z, HEAP_RADIUS, soil, (i, k, now) => piled(this.seenFrom(x, z, HEAP_RADIUS, i, k, now)), DIG.maxHeight)
    const placed = pile(volume * (1 - CRUMBS.share))
    // Nothing rolls down from a heap that takes no more.
    if (placed === 0) return 0
    const strewn = this.strew(x, z, HEAP_RADIUS, volume)
    const rest = pile(volume * CRUMBS.share - strewn)
    this.settle(area)
    return placed + strewn + rest
  }

  /** Crumbs of a scoop with this volume around a hole or a heap. Returns how much of it they are. */
  private strew(x: number, z: number, radius: number, volume: number): number {
    return this.spread(x, z, radius * CRUMBS.to, volume * CRUMBS.share, (i, k, now) => crumbled(this.seenFrom(x, z, radius, i, k, now)), CRUMBS.highest)
  }

  /**
   * Water carries heaped soil away: slowly what nothing holds, and all of it where it runs fast, so an earth dam that overflows
   * gives in. Returns what it took. Listeners hear of it with `tell`.
   */
  wash(dt: number, water: Current): readonly Washed[] {
    const { change, cell } = this
    const washed: Washed[] = []
    const deepest = new Map<number, Untold>()
    for (const c of this.heaped) {
      const from = this.waterAt(c, water)
      if (from < 0) continue
      const now = change[c]!
      const isHeld = water.holds(c)
      // At the edge of the water only what is loose gives in, from below.
      if (isHeld && from !== c) continue
      const loss = Math.min(now, lossRate(water.speed(from), now, isHeld) * dt)
      if (loss <= 0) continue
      this.set(c, now - loss)
      this.note(deepest, c, loss)
      washed.push({ cell: c, volume: loss * cell * cell })
    }
    this.addUntold(deepest)
    this.tell()
    return washed
  }

  /** The cell whose water reaches the soil in a cell: its own, or one beside it where a heap rises above the surface. -1 for none. */
  private waterAt(c: number, water: Current): number {
    if (water.depth(c) >= WASH.depth) return c
    let [best, fastest] = [-1, -1]
    for (const beside of [c - this.nz, c + this.nz, c - 1, c + 1]) {
      const depth = beside < 0 || beside >= this.change.length ? 0 : water.depth(beside)
      if (depth < WASH.depth || this.cellHeight(beside) + depth < this.base[c]!) continue
      const speed = water.speed(beside)
      if (speed > fastest) [best, fastest] = [beside, speed]
    }
    return best
  }

  /** Soil sinks out of the water and comes to lie around a spot, in each cell no more than there is `room` for, metres. Returns how much did. */
  lay(x: number, z: number, volume: number, room: (c: number) => number): number {
    const area = this.areaAround(x, z, LAID_RADIUS)
    if (!area || volume <= 0) return 0
    let share = 0
    this.each(area, (i, k, c) => { if (room(c) > 0) share += this.bowl(i, k, x, z, LAID_RADIUS) })
    if (share === 0) return 0
    const lift = volume / (share * this.cell * this.cell)
    const deepest = new Map<number, Untold>()
    let laid = 0
    this.each(area, (i, k, c) => {
      const now = this.change[c]!
      const more = Math.min(room(c), DIG.maxHeight - now, lift * this.bowl(i, k, x, z, LAID_RADIUS))
      if (more <= 0) return
      this.set(c, now + more)
      this.note(deepest, c, more)
      laid += this.change[c]! - now
    })
    this.addUntold(deepest)
    return laid * this.cell * this.cell
  }

  private note(deepest: Map<number, Untold>, c: number, by: number): void {
    const i = Math.floor(c / this.nz)
    const { area, depth } = deepest.get(stretchAt(i)) ?? { area: NO_AREA, depth: 0 }
    deepest.set(stretchAt(i), { area: including(area, i, c - i * this.nz), depth: Math.max(depth, by) })
  }

  private addUntold(more: ReadonlyMap<number, Untold>): void {
    for (const [stretch, { area, depth }] of more) {
      const before = this.untold.get(stretch)
      this.untold.set(stretch, before ? { area: including(including(before.area, area.i0, area.k0), area.i1, area.k1), depth: before.depth + depth } : { area, depth })
    }
  }

  /** Listeners hear what the water did where it can be seen by now. What stands too steep then slides down. */
  tell(): void {
    for (const [stretch, { area, depth }] of [...this.untold]) {
      if (depth < WASH.notable) continue
      this.untold.delete(stretch)
      this.settle(area)
    }
  }

  /** Net soil added since the start, cubic metres. */
  volumeChange(): number {
    let sum = 0
    for (const v of this.change) sum += v
    return sum * this.cell * this.cell
  }

  /** All that was dug out or heaped up, for `restore`. */
  changes(): Runs {
    const { nz, touched, change } = this
    const columns = Array.from(touched.keys()).filter((i) => touched[i] === 1)
    return toRuns(columns.map((i) => [i * nz, (i + 1) * nz] as const), (c) => Math.round(change[c]! / SAVED_SOIL))
  }

  /** Bring back an earlier walk. Only before anybody listens: nobody is told. */
  restore(changes: Runs): void {
    eachInRuns(changes, (c, value) => this.set(c, value * SAVED_SOIL))
  }

  private each(area: Area, visit: (i: number, k: number, c: number) => void): void {
    for (let i = area.i0; i <= area.i1; i++) for (let k = area.k0; k <= area.k1; k++) visit(i, k, i * this.nz + k)
  }

  private edit(area: Area, next: (i: number, k: number, now: number) => number): number {
    let sum = 0
    this.each(area, (i, k, c) => {
      const now = this.change[c]!
      this.set(c, next(i, k, now))
      sum += this.change[c]! - now
    })
    return sum * this.cell * this.cell
  }

  private set(c: number, value: number): void {
    if (!this.journal.has(c)) this.journal.set(c, this.change[c]!)
    this.put(c, value)
  }

  private put(c: number, value: number): void {
    this.change[c] = value
    this.touched[Math.floor(c / this.nz)] = 1
    if (value > SETTLED) this.heaped.add(c)
    else this.heaped.delete(c)
  }

  /** What this player dug, heaped up or lost to the stream since the last call, or null. */
  takeEdits(): GroundEdits | null {
    if (this.journal.size === 0) return null
    const changed = [...this.journal].filter(([c, before]) => this.change[c] !== before)
    this.journal.clear()
    if (changed.length === 0) return null
    return { cells: Uint32Array.from(changed, ([c]) => c), deltas: Float32Array.from(changed, ([c, before]) => this.change[c]! - before) }
  }

  /** All that differs from the original ground, for somebody who arrives later. */
  allEdits(): GroundEdits {
    const cells: number[] = []
    this.change.forEach((value, c) => { if (value !== 0) cells.push(c) })
    return { cells: Uint32Array.from(cells), deltas: Float32Array.from(cells, (c) => this.change[c]!) }
  }

  /** What another player did to the ground. Changes add up, so two who dig at the same spot both count. */
  applyEdits({ cells, deltas }: GroundEdits): void {
    const { nz } = this
    const stretches = new Map<number, Area>()
    for (let n = 0; n < Math.min(cells.length, deltas.length); n++) {
      const [c, delta] = [cells[n]!, deltas[n]!]
      if (c >= this.change.length || !Number.isFinite(delta)) continue
      const before = this.change[c]!
      this.put(c, clamp(before + delta, -DIG.maxDepth - SHARED_SLACK, DIG.maxHeight + SHARED_SLACK))
      // A cell that this player is changing too: what the other did there is not this player's to tell.
      const own = this.journal.get(c)
      if (own !== undefined) this.journal.set(c, own + this.change[c]! - before)
      const i = Math.floor(c / nz)
      const k = c - i * nz
      stretches.set(stretchAt(i), including(stretches.get(stretchAt(i)) ?? NO_AREA, i, k))
    }
    for (const area of stretches.values()) this.announce(area)
  }

  /** Slopes steeper than loose soil can hold slide down. Banks the player never touched stay. */
  private settle(area: Area): void {
    const reach = 5
    const wide = {
      i0: Math.max(1, area.i0 - reach), i1: Math.min(this.nx - 2, area.i1 + reach),
      k0: Math.max(1, area.k0 - reach), k1: Math.min(this.nz - 2, area.k1 + reach),
    }
    for (let pass = 0; pass < SLUMP_PASSES; pass++) {
      let moved = false
      this.each(wide, (i, k, c) => {
        if (i < wide.i1) moved = this.slide(c, c + this.nz) || moved
        if (k < wide.k1) moved = this.slide(c, c + 1) || moved
      })
      if (!moved) break
    }
    this.announce(wide)
  }

  private slide(a: number, b: number): boolean {
    const { base, change } = this
    if (change[a] === 0 && change[b] === 0) return false
    const natural = base[a]! - base[b]!
    const now = natural + change[a]! - change[b]!
    const limit = Math.max(steepest(this.column(a), a % this.nz) * this.cell, Math.abs(natural))
    const excess = Math.abs(now) - limit
    if (excess < 0.002) return false
    const shift = excess * 0.35 * Math.sign(now)
    const [nextA, nextB] = [change[a]! - shift, change[b]! + shift]
    if (Math.min(nextA, nextB) < -DIG.maxDepth || Math.max(nextA, nextB) > DIG.maxHeight) return false
    this.set(a, nextA)
    this.set(b, nextB)
    return true
  }

  private announce(area: Area): void {
    const padded = {
      i0: clamp(area.i0 - 1, 0, this.nx - 1), i1: clamp(area.i1 + 1, 0, this.nx - 1), k0: clamp(area.k0 - 1, 0, this.nz - 1), k1: clamp(area.k1 + 1, 0, this.nz - 1),
    }
    for (const listener of this.listeners) listener(padded)
  }
}
