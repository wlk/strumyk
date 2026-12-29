import { clamp } from '../core/math'
import type { WaterSim } from './waterSim'

/** Seconds between two updates: silt moves slowly, and the water has its own, shorter steps. */
const EVERY = 1 / 15
/** Water thinner than this carries nothing, metres. */
const THIN = 0.003
/** Less than this cannot be seen and is forgotten. */
const TRACE = 0.004
/** Seconds after which a cloud has sunk to about a third. */
const SINKING = 16
/** How fast a cloud grows by itself in still water, m²/s. */
const SPREADING = 0.004
/** The water is never faster than this, m/s: how far silt can get in one update. */
const FASTEST = 2.5
/**
 * A bed that was churned up goes on giving off silt: at first `share` of the first cloud per second, from the
 * inner `within` of its radius, and after `seconds` about a third of that.
 */
const SEEPING = { share: 0.6, within: 0.6, seconds: 3 } as const
/** At so many places at once: more than the steps of four runners. Somebody who sends more of them only stirs up the newest. */
const MOST_SEEPS = 100

interface Seep { readonly x: number; readonly z: number; readonly radius: number; readonly amount: number }

/**
 * Silt that something stirred up from the bed of the stream. It clouds the water, drifts with it, spreads and sinks
 * again. Nearly all of the stream is clear nearly all of the time, so only the cells between `lo` and `hi` of the
 * columns `first`..`last` are looked at, and nothing at all while the water is clear.
 */
export class Silt {
  /** How muddy the water of each cell is, 0..1. The same cells as the water. */
  cloud: Float32Array
  private next: Float32Array
  /** First and last muddy cell of each column; `lo` above `hi` where there is none. */
  private lo: Int16Array
  private hi: Int16Array
  private nextLo: Int16Array
  private nextHi: Int16Array
  private first: number
  private last = -1
  private waited = 0
  private changed = 0
  private seeps: readonly Seep[] = []
  private readonly velocity = new Float32Array(2)
  /** Cells that silt can cross in one update, and one more for what spreads. */
  private readonly margin: number

  constructor(private readonly water: WaterSim) {
    const { nx, nz, cell } = water
    this.cloud = new Float32Array(nx * nz)
    this.next = new Float32Array(nx * nz)
    this.lo = new Int16Array(nx).fill(nz)
    this.hi = new Int16Array(nx).fill(-1)
    this.nextLo = new Int16Array(nx).fill(nz)
    this.nextHi = new Int16Array(nx).fill(-1)
    this.first = nx
    this.margin = Math.ceil((FASTEST * EVERY) / cell) + 1
  }

  /** Whether there is any silt in the water. */
  get murky(): boolean { return this.last >= this.first || this.seeps.length > 0 }
  /** Grows whenever the cloud is not what it was. */
  get changes(): number { return this.changed }
  /** Columns between which all the silt is; `first` above `last` while the water is clear. */
  get columns(): { readonly first: number; readonly last: number } { return { first: this.first, last: this.last } }

  /** First and last muddy cell of column i: the first is above the last where the column is clear. */
  lowest(i: number): number { return this.lo[i]! }
  highest(i: number): number { return this.hi[i]! }

  /** How muddy the water is at one place, 0..1. */
  at(x: number, z: number): number {
    const c = this.water.indexAt(x, z)
    return c < 0 ? 0 : this.cloud[c]!
  }

  /** Something churns up the bed around (x, z): `amount` 0..1 in the middle, nothing from `radius` metres on. */
  stir(x: number, z: number, radius: number, amount: number): void {
    if (amount <= 0 || radius <= 0) return
    const before = this.changed
    this.add(x, z, radius, amount)
    if (this.changed > before) this.seeps = [...this.seeps.slice(1 - MOST_SEEPS), { x, z, radius: radius * SEEPING.within, amount: amount * SEEPING.share }]
  }

  private add(x: number, z: number, radius: number, amount: number): void {
    const { water, cloud } = this
    const { nx, nz, cell, minX, minZ, depth } = water
    const [i0, i1] = [Math.max(0, Math.floor((x - radius - minX) / cell)), Math.min(nx - 1, Math.floor((x + radius - minX) / cell))]
    const [k0, k1] = [Math.max(0, Math.floor((z - radius - minZ) / cell)), Math.min(nz - 1, Math.floor((z + radius - minZ) / cell))]
    for (let i = i0; i <= i1; i++) {
      for (let k = k0; k <= k1; k++) {
        const c = i * nz + k
        const [dx, dz] = [minX + (i + 0.5) * cell - x, minZ + (k + 0.5) * cell - z]
        const more = amount * (1 - (dx * dx + dz * dz) / (radius * radius))
        if (more <= TRACE || depth[c]! < THIN) continue
        cloud[c] = Math.min(1, cloud[c]! + more)
        this.include(i, k)
        this.changed++
      }
    }
  }

  private include(i: number, k: number): void {
    if (k < this.lo[i]!) this.lo[i] = k
    if (k > this.hi[i]!) this.hi[i] = k
    if (i < this.first) this.first = i
    if (i > this.last) this.last = i
  }

  update(dt: number): void {
    if (!this.murky) return
    this.waited += dt
    if (this.waited < EVERY) return
    this.drift(this.waited)
    this.seep(this.waited)
    this.waited = 0
    this.changed++
  }

  private seep(dt: number): void {
    if (this.seeps.length === 0) return
    for (const { x, z, radius, amount } of this.seeps) this.add(x, z, radius, amount * dt)
    const left = Math.exp(-dt / SEEPING.seconds)
    this.seeps = this.seeps.map((seep) => ({ ...seep, amount: seep.amount * left })).filter(({ amount }) => amount * EVERY > TRACE)
  }

  /** One update: every cell takes the silt of the place its water came from, mixes with its neighbours and loses some. */
  private drift(dt: number): void {
    const { water, cloud, next, lo, hi, nextLo, nextHi, margin, velocity } = this
    const { nx, nz, cell, depth } = water
    const left = Math.exp(-dt / SINKING)
    const mix = (SPREADING * dt) / (cell * cell)
    const [from, to] = [Math.max(0, this.first - margin), Math.min(nx - 1, this.last + margin)]
    let [first, last] = [nx, -1]
    for (let i = from; i <= to; i++) {
      // Silt can only arrive from the columns and cells within reach.
      let [k0, k1] = [nz, -1]
      for (let j = Math.max(0, i - margin); j <= Math.min(nx - 1, i + margin); j++) {
        if (lo[j]! < k0) k0 = lo[j]!
        if (hi[j]! > k1) k1 = hi[j]!
      }
      let [low, high] = [nz, -1]
      for (let k = Math.max(0, k0 - margin); k <= Math.min(nz - 1, k1 + margin); k++) {
        const c = i * nz + k
        if (depth[c]! < THIN) continue
        water.cellVelocity(c, velocity)
        const here = this.sample(i - (velocity[0]! * dt) / cell, k - (velocity[1]! * dt) / cell)
        const around = this.wetOr(here, c - nz, i > 0) + this.wetOr(here, c + nz, i < nx - 1) + this.wetOr(here, c - 1, k > 0) + this.wetOr(here, c + 1, k < nz - 1)
        const now = (here + mix * (around - 4 * here)) * left
        if (now <= TRACE) continue
        next[c] = now
        if (k < low) low = k
        high = k
      }
      nextLo[i] = low
      nextHi[i] = high
      if (high < low) continue
      if (i < first) first = i
      last = i
    }
    // What was is wiped, so that the buffer is clean when its turn comes again.
    for (let i = this.first; i <= this.last; i++) {
      if (hi[i]! >= lo[i]!) cloud.fill(0, i * nz + lo[i]!, i * nz + hi[i]! + 1)
      lo[i] = nz
      hi[i] = -1
    }
    ;[this.cloud, this.next, this.lo, this.nextLo, this.hi, this.nextHi] = [next, cloud, nextLo, lo, nextHi, hi]
    ;[this.first, this.last] = [first, last]
  }

  /** The silt of a neighbour, or `own` where there is no water to mix with. */
  private wetOr(own: number, c: number, inside: boolean): number {
    return inside && this.water.depth[c]! >= THIN ? this.cloud[c]! : own
  }

  /** The cloud between four cells, at a place given in cells. */
  private sample(i: number, k: number): number {
    const { cloud } = this
    const { nx, nz } = this.water
    const [a, b] = [clamp(i, 0, nx - 1), clamp(k, 0, nz - 1)]
    const [i0, k0] = [Math.min(nx - 2, Math.floor(a)), Math.min(nz - 2, Math.floor(b))]
    const [fi, fk] = [a - i0, b - k0]
    const c = i0 * nz + k0
    return (cloud[c]! * (1 - fk) + cloud[c + 1]! * fk) * (1 - fi) + (cloud[c + nz]! * (1 - fk) + cloud[c + nz + 1]! * fk) * fi
  }
}
