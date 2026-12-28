import { clamp01 } from '../core/math'
import { lumpKey, sizeOf, type Daub, type Lump } from '../world/daub'
import { lossRate } from '../world/looseSoil'
import type { WaterSim } from './waterSim'

/** Mud that sticks to wood or stones holds against everything but the fastest water: m/s, and metres per second that it loses for each m/s above it. */
const HELD = { speed: 1, rate: 0.0015 } as const
/** Soil on the ground only loses its top. A lump that nothing holds goes soft all around: so many times faster. */
const FROM_ALL_SIDES = 2.5
/** A lump is only made smaller when this share of it is gone: picture, water and colliders have to follow every time. */
const NOTICED = 0.12
/** The water beside a lump counts, because there is none inside of it: this far from its rim, metres. */
const BESIDE = 0.12
const AROUND = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const
/** Water shallower than this takes nothing, metres. */
const WET = 0.01

/** How deep a lump is in the water, 0..1, and how fast that runs past it, m/s. */
const waterAt = (sim: WaterSim, { at, out, volume }: Lump): { readonly under: number; readonly speed: number } => {
  const { wide, thick } = sizeOf({ volume })
  const half = Math.hypot(wide * Math.hypot(out.x, out.z), thick * out.y)
  let [under, speed] = [0, 0]
  for (const [dx, dz] of AROUND) {
    const [x, z] = [at.x + dx * (wide + BESIDE), at.z + dz * (wide + BESIDE)]
    const surface = sim.surfaceAt(x, z)
    if (surface === null || sim.depthAt(x, z) < WET) continue
    under = Math.max(under, clamp01((surface - at.y + half) / (2 * half)))
    const v = sim.velocityAt(x, z)
    speed = Math.max(speed, Math.hypot(v.x, v.z))
  }
  return { under, speed }
}

/** Whether the water reaches a lump. */
export const isInWater = (sim: WaterSim, lump: Lump): boolean => waterAt(sim, lump).under > 0

/** The stream takes mud that nothing holds, and wears down what is in its way. */
export class MudWash {
  /** What is gone of each lump already, but not taken off it yet, cubic metres. */
  private readonly worn = new Map<string, number>()

  /** `carryOff`: where the mud goes with the water. */
  constructor(private readonly daub: Daub, private readonly sim: WaterSim, private readonly carryOff: (x: number, z: number, volume: number) => void) {}

  /** `isHeld`: whether wood or stones hold it. It is only asked for lumps in the water. */
  step(dt: number, lumps: readonly Lump[], isHeld: (lump: Lump) => boolean): void {
    for (const key of this.worn.keys()) if (!this.daub.get(key)) this.worn.delete(key)
    for (const lump of lumps) {
      const { under, speed } = waterAt(this.sim, lump)
      if (under <= 0) continue
      const rate = isHeld(lump) ? Math.max(0, speed - HELD.speed) * HELD.rate : lossRate(speed, Infinity, false) * FROM_ALL_SIDES
      if (rate > 0) this.wear(lump, rate * dt * under * Math.PI * sizeOf(lump).wide ** 2)
    }
  }

  private wear(lump: Lump, volume: number): void {
    const key = lumpKey(lump)
    const worn = (this.worn.get(key) ?? 0) + volume
    if (worn < lump.volume * NOTICED) {
      this.worn.set(key, worn)
      return
    }
    this.worn.delete(key)
    this.carryOff(lump.at.x, lump.at.z, this.daub.take(key, worn))
  }
}
