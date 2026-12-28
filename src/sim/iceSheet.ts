import { clamp, lerp, smoothstep } from '../core/math'
import { noise2 } from '../core/noise'
import { iceCover } from './ice'
import type { WaterSim } from './waterSim'

/** Damage at which plates of ice come loose: the first ones early, the last ones late. The water shader uses the same numbers. */
export const LOOSE = { from: 0.35, to: 0.75 } as const
const HALF_LOOSE = (LOOSE.from + LOOSE.to) / 2
/**
 * How much the ice takes, in kicks: what a blow of strength 1 is divided by. The first frost makes a skin that a boot
 * goes through, the hardest one a plate that has to be broken on purpose. `grows`: it gets thick late, with this power of the frost.
 */
const STRENGTH = { thin: 0.4, thick: 4.375, grows: 2.5 } as const
/**
 * Ice is not the same everywhere: in patches of this size, metres, it takes between `least` and `most` times as much.
 * `spread` makes the thinnest and the thickest of them more than rare. The water shader draws the same patches.
 */
export const PATCHES = { size: 1.3, least: 0.5, most: 1.6, spread: 1.4 } as const
/** Toward open water it gets thinner: this share is left where it only just closes. */
const AT_THE_EDGE = 0.45
/**
 * What is less than this share of what the ice takes does nothing to it at all: so thick ice carries a walker
 * for as long as they like, and a kick still cracks the thickest there is.
 */
const HOLDS = 0.12
/**
 * What comes down on the ice. A blow chips it: twice as hard, twice the harm. A weight bends it, and the harm grows
 * with the square: ice that is only a little too thin cracks under a boot, and ice that is much too thin gives way at once.
 */
export type IceLoad = 'blow' | 'weight'
/** Ice that is cracked all through takes this much less. */
const CRACKED = 0.5
/** What a walker puts on one boot, with every step and when a jump ends, in kicks. */
export const WEIGHT = { step: 0.2, landing: 0.45 } as const
/** Ice carries somebody who steps onto it where this much of it is whole, and somebody who stands on it down to less. */
export const CARRIES = { onto: 0.6, still: 0.4 } as const
/** Enough for any ice: a shovel, or legs that stand in the water up to the knees. */
export const THROUGH = 20
/** Damage that freezes over per second in the hardest frost. */
const HEALING = 0.0085
const UPDATE_SECONDS = 0.5
/** Less ice than this is not worth breaking, less frost than this has melted it all. */
const ICY = 0.15
const THAWED = 0.02

/** What a blow did: how much ice it met, 0..1, how much worse the worst of it got, 0..1, and how many cells of open water it made. */
export interface IceBlow { readonly met: number; readonly opened: number; readonly harm: number }
const MISSED: IceBlow = Object.freeze({ met: 0, opened: 0, harm: 0 })

const openness = (damage: number): number => smoothstep(LOOSE.from, LOOSE.to, damage)

/** How much stronger or weaker than elsewhere the ice is at a place. The same for everybody, in every winter. */
export const iceVariety = (x: number, z: number): number => {
  const patch = clamp(noise2(x / PATCHES.size + 37.1, z / PATCHES.size - 11.7) * PATCHES.spread, -1, 1)
  return lerp(PATCHES.least, PATCHES.most, patch * 0.5 + 0.5)
}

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

  /** `variety`: how much more the ice takes at a place than the frost alone would make it. */
  constructor(private readonly water: WaterSim, private readonly variety: (x: number, z: number) => number = iceVariety) {
    this.damage = new Float32Array(water.depth.length)
  }

  /** Whether there is any frost at all: without it nothing has to be asked about ice. */
  get isFrozen(): boolean { return this.frost >= THAWED }
  /** Grows with every change of the damage. */
  get version(): number { return this.changes }
  /** Cells that are damaged at the moment. */
  get cells(): Iterable<number> { return this.broken }

  /** Ice at one spot, 0 open water .. 1 closed. */
  coverAt(x: number, z: number): number {
    const c = this.water.indexAt(x, z)
    return c < 0 ? 0 : this.freezing(c) * (1 - openness(this.damage[c]!))
  }

  /** Where the ice of a place lies between the thinnest, 0, and the thickest there is in the same frost, 1. */
  patchAt(x: number, z: number): number { return clamp((this.variety(x, z) - PATCHES.least) / (PATCHES.most - PATCHES.least), 0, 1) }

  /** How much the ice at one spot takes, in kicks: 0 where there is none. */
  strengthAt(x: number, z: number): number {
    const c = this.water.indexAt(x, z)
    const ice = c < 0 ? 0 : this.freezing(c)
    return ice < ICY ? 0 : this.strength(c, x, z, ice)
  }

  /** Ice there would be if nobody had touched it. */
  private freezing(c: number): number {
    const depth = this.water.depth[c]!
    if (this.frost < THAWED || depth <= 0) return 0
    this.water.cellVelocity(c, this.velocity)
    return iceCover(this.frost, Math.hypot(this.velocity[0]!, this.velocity[1]!), depth)
  }

  /** What the ice of a cell takes as it is now. `ice` is how much of the cell freezes. */
  private strength(c: number, x: number, z: number, ice: number): number {
    const whole = lerp(STRENGTH.thin, STRENGTH.thick, this.frost ** STRENGTH.grows) * this.variety(x, z) * lerp(AT_THE_EDGE, 1, ice)
    return whole * (1 - CRACKED * this.damage[c]!)
  }

  /** Something comes down from above: hardest in the middle, cracks further out. Ice that takes much more than this holds, unharmed. */
  strike(x: number, z: number, radius: number, force: number, load: IceLoad = 'blow'): IceBlow {
    if (this.frost < THAWED) return MISSED
    const { water, damage } = this
    const { cell, minX, minZ, nx, nz } = water
    let [met, opened, harm] = [0, 0, 0]
    for (let i = Math.max(0, water.columnAt(x - radius)); i <= Math.min(nx - 1, water.columnAt(x + radius)); i++) {
      for (let k = Math.max(0, water.rowAt(z - radius)); k <= Math.min(nz - 1, water.rowAt(z + radius)); k++) {
        const cx = minX + (i + 0.5) * cell
        const cz = minZ + (k + 0.5) * cell
        const away = Math.hypot(cx - x, cz - z) / radius
        const c = i * nz + k
        const ice = away < 1 ? this.freezing(c) : 0
        if (ice < ICY) continue
        const before = damage[c]!
        met = Math.max(met, ice * (1 - openness(before)))
        const share = force / this.strength(c, cx, cz, ice)
        if (share < HOLDS) continue
        const blow = load === 'weight' ? share * share / HOLDS : share
        const after = Math.min(1, before + blow * (1 - away * away))
        if (after === before) continue
        harm = Math.max(harm, after - before)
        if (before < HALF_LOOSE && after >= HALF_LOOSE) opened++
        damage[c] = after
        this.broken.add(c)
      }
    }
    if (met === 0) return MISSED
    if (harm > 0) this.changes++
    return { met, opened, harm }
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
