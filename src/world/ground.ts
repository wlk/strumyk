import { clamp } from '../core/math'
import { eachInRuns, toRuns, type Runs } from '../core/runs'
import { WORLD } from './stream'
import { terrainHeight } from './terrain'

export const DIG = {
  radius: 0.3,
  /** Depth of one scoop in its middle. */
  scoop: 0.13,
  maxDepth: 0.9,
  maxHeight: 1.1,
} as const

/** Steepest slope of loose soil, rise per run. */
const REPOSE = 1.15
const SLUMP_PASSES = 14
const HEAP_RADIUS = 0.34
/** Current that starts to carry soil away, m/s, and how fast it does. */
const WASH = { speed: 0.55, rate: 0.035, depth: 0.01, notable: 0.003 } as const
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
const NOTHING_WASHED: { readonly area: Area; readonly depth: number } = { area: { i0: Infinity, i1: -1, k0: Infinity, k1: -1 }, depth: 0 }
export interface Current { depth(c: number): number; speed(c: number): number }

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
  readonly base: Float32Array
  /** Metres above (+) or below (-) the original ground. */
  readonly change: Float32Array
  /** Columns whose original height is known. */
  private readonly known: Uint8Array
  private readonly heaped = new Set<number>()
  /** Columns in which somebody dug or heaped up soil. */
  private readonly touched: Uint8Array
  /** Soil that went since the listeners last heard of it: they need not follow every grain. */
  private washed = NOTHING_WASHED
  private readonly listeners = new Set<(area: Area) => void>()
  /** What cells were before this player changed them, since `takeEdits` was last called. */
  private readonly journal = new Map<number, number>()

  /** The whole stream is prepared piece by piece where it is needed, a shorter stretch at once. */
  constructor(stretch: { readonly minX: number; readonly maxX: number } = WORLD) {
    const { cell } = this
    this.minX = stretch.minX
    this.nx = Math.round((stretch.maxX - stretch.minX) / cell)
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

  /** Whether the shovel can work here: not at the very edge of the grid. */
  canChange(x: number, z: number): boolean { return this.areaAround(x, z, HEAP_RADIUS) !== null }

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

  /** Take one scoop out. Returns the volume in cubic metres. */
  dig(x: number, z: number): number {
    const area = this.areaAround(x, z, DIG.radius)
    if (!area) return 0
    const removed = this.edit(area, (i, k, now) => Math.min(now, Math.max(-DIG.maxDepth, now - DIG.scoop * this.bowl(i, k, x, z, DIG.radius))))
    this.settle(area)
    return -removed
  }

  /** Put soil down. Returns how much found room. */
  heap(x: number, z: number, volume: number): number {
    const area = this.areaAround(x, z, HEAP_RADIUS)
    if (!area || volume <= 0) return 0
    let left = volume
    // The pile stops growing at the limit, so a few rounds spread the rest over the lower cells.
    for (let round = 0; round < 4 && left > volume * 1e-7; round++) {
      let share = 0
      this.each(area, (i, k, c) => { if (this.change[c]! < DIG.maxHeight) share += this.bowl(i, k, x, z, HEAP_RADIUS) })
      if (share === 0) break
      const lift = left / (share * this.cell * this.cell)
      left -= this.edit(area, (i, k, now) => Math.max(now, Math.min(DIG.maxHeight, now + lift * this.bowl(i, k, x, z, HEAP_RADIUS))))
    }
    this.settle(area)
    return volume - left
  }

  /** Fast water carries heaped soil away: an earth dam that overflows for long gives in. */
  wash(dt: number, water: Current): void {
    let { i0, i1, k0, k1 } = this.washed.area
    let deepest = 0
    for (const c of this.heaped) {
      if (water.depth(c) < WASH.depth) continue
      const excess = water.speed(c) - WASH.speed
      if (excess <= 0) continue
      const next = Math.max(0, this.change[c]! - excess * WASH.rate * dt)
      deepest = Math.max(deepest, this.change[c]! - next)
      this.set(c, next)
      const i = Math.floor(c / this.nz)
      const k = c - i * this.nz
      ;[i0, i1, k0, k1] = [Math.min(i0, i), Math.max(i1, i), Math.min(k0, k), Math.max(k1, k)]
    }
    this.washed = { area: { i0, i1, k0, k1 }, depth: this.washed.depth + deepest }
    if (this.washed.depth < WASH.notable) return
    this.washed = NOTHING_WASHED
    this.announce({ i0, i1, k0, k1 })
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
    const stretches = new Map<number, { i0: number; i1: number; k0: number; k1: number }>()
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
      const area = stretches.get(stretchAt(i))
      if (area) [area.i0, area.i1, area.k0, area.k1] = [Math.min(area.i0, i), Math.max(area.i1, i), Math.min(area.k0, k), Math.max(area.k1, k)]
      else stretches.set(stretchAt(i), { i0: i, i1: i, k0: k, k1: k })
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
    const limit = Math.max(REPOSE * this.cell, Math.abs(natural))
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
