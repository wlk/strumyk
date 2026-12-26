import { lerp, smoothstep } from '../core/math'
import { iceCover } from './ice'
import type { WaterSim } from './waterSim'

/** Damage at which plates of ice come loose: the first ones early, the last ones late. The water shader uses the same numbers. */
export const LOOSE = { from: 0.35, to: 0.75 } as const
const HALF_LOOSE = (LOOSE.from + LOOSE.to) / 2
/** What a blow of strength 1 is divided by: thin ice breaks at once, thick ice cracks first. */
const TOUGHNESS = { thin: 0.7, thick: 1.6 } as const
/** Damage that freezes over per second in the hardest frost. */
const HEALING = 0.0085
const UPDATE_SECONDS = 0.5
/** Less ice than this is not worth breaking, less frost than this has melted it all. */
const ICY = 0.15
const THAWED = 0.02

/** What a blow did: how much ice it met, 0..1, and how many cells of open water it made. */
export interface IceBlow { readonly met: number; readonly opened: number }
const MISSED: IceBlow = Object.freeze({ met: 0, opened: 0 })

const openness = (damage: number): number => smoothstep(LOOSE.from, LOOSE.to, damage)

/**
 * The ice on the stream as something that breaks. Where water freezes follows from frost, speed and depth;
 * this remembers where somebody broke it, on the same grid as the water. Holes slowly freeze over from the rim.
 */
export class IceSheet {
  /** 0 whole, 1 broken to pieces. Edited in place, like the buffers of the water. */
  readonly damage: Float32Array
  private readonly broken = new Set<number>()
  private readonly velocity = [0, 0]
  private frost = 0
  private pending = 0
  private changes = 0

  constructor(private readonly water: WaterSim) { this.damage = new Float32Array(water.depth.length) }

  /** Grows with every change of the damage. */
  get version(): number { return this.changes }
  /** Cells that are damaged at the moment. */
  get cells(): Iterable<number> { return this.broken }

  /** Ice at one spot, 0 open water .. 1 closed. */
  coverAt(x: number, z: number): number {
    const c = this.water.indexAt(x, z)
    return c < 0 ? 0 : this.freezing(c) * (1 - openness(this.damage[c]!))
  }

  /** Ice there would be if nobody had touched it. */
  private freezing(c: number): number {
    const depth = this.water.depth[c]!
    if (this.frost < THAWED || depth <= 0) return 0
    this.water.cellVelocity(c, this.velocity)
    return iceCover(this.frost, Math.hypot(this.velocity[0]!, this.velocity[1]!), depth)
  }

  /** A blow from above: strongest in the middle, cracks further out. */
  strike(x: number, z: number, radius: number, force: number): IceBlow {
    if (this.frost < THAWED) return MISSED
    const { water, damage } = this
    const { cell, minX, minZ, nx, nz } = water
    const blow = force / lerp(TOUGHNESS.thin, TOUGHNESS.thick, this.frost)
    let [met, opened] = [0, 0]
    for (let i = Math.max(0, water.columnAt(x - radius)); i <= Math.min(nx - 1, water.columnAt(x + radius)); i++) {
      for (let k = Math.max(0, water.rowAt(z - radius)); k <= Math.min(nz - 1, water.rowAt(z + radius)); k++) {
        const away = Math.hypot(minX + (i + 0.5) * cell - x, minZ + (k + 0.5) * cell - z) / radius
        const c = i * nz + k
        const ice = away < 1 ? this.freezing(c) : 0
        if (ice < ICY) continue
        const before = damage[c]!
        const after = Math.min(1, before + blow * (1 - away * away))
        met = Math.max(met, ice * (1 - openness(before)))
        if (before < HALF_LOOSE && after >= HALF_LOOSE) opened++
        damage[c] = after
        this.broken.add(c)
      }
    }
    if (met === 0) return MISSED
    this.changes++
    return { met, opened }
  }

  /** `frost` is how far the stream has frozen, 0..1. */
  update(frost: number, dt: number): void {
    this.frost = frost
    if (this.broken.size === 0) return
    this.pending += dt
    if (this.pending < UPDATE_SECONDS) return
    const healed = frost < THAWED ? 1 : HEALING * frost * this.pending
    this.pending = 0
    this.changes++
    for (const c of this.broken) {
      const left = Math.max(0, this.damage[c]! - healed)
      this.damage[c] = left
      if (left === 0) this.broken.delete(c)
    }
  }
}
