import { clamp01 } from '../core/math'
import type { Current, Ground, GroundEdits, Washed } from '../world/ground'
import type { Silt } from './silt'
import type { StreamWater } from './streamWater'

/** Soil within one square of this size travels together, metres. */
const BLOCK = 0.4
/** Water faster than this keeps everything afloat, m/s. In standing water this share of a load sinks each second. */
const SINKING = { below: 0.5, share: 0.4 } as const
/** The finest part never settles where anybody could see it: share of a load that is lost each second. */
const DISSOLVED = 0.02
/** Less than this is forgotten, cubic metres. */
const TRACE = 2e-6
/** It does not fill the stream up to the surface, metres of water that stay above it, and no more than this comes to lie in one place at a time. */
const ABOVE = 0.04
const AT_ONCE = 0.004
/** Water that takes this much soil each second is as muddy as can be, cubic metres, and a cloud is this wide, metres. */
const MURKY = { volume: 0.0012, radius: 0.32 } as const
/** Clouds that another player's stream makes here at a time, the largest: nobody can make up so many that it takes long. */
const MOST_CLOUDS = 40

export interface Load { readonly x: number; readonly z: number; readonly volume: number }

/** One load for each square, where most of it is: a dam that washes away would send off thousands of them otherwise. */
const merged = (loads: readonly Load[]): readonly Load[] => {
  const blocks = new Map<string, Load>()
  for (const { x, z, volume } of loads) {
    const key = `${Math.floor(x / BLOCK)}:${Math.floor(z / BLOCK)}`
    const { x: sumX, z: sumZ, volume: sum } = blocks.get(key) ?? { x: 0, z: 0, volume: 0 }
    blocks.set(key, { x: sumX + x * volume, z: sumZ + z * volume, volume: sum + volume })
  }
  return [...blocks.values()].map(({ x, z, volume }) => ({ x: x / volume, z: z / volume, volume }))
}

/** Soil on its way with the stream: the water takes it where nothing holds it, gets muddy, and lets it sink where it slows down. */
export class Sediment {
  private loads: readonly Load[] = []

  constructor(private readonly ground: Ground, private readonly water: StreamWater, private readonly silt: Silt) {}

  /** What is in the water at the moment, cubic metres. */
  get afloat(): number { return this.loads.reduce((sum, { volume }) => sum + volume, 0) }

  /** `current`: the water as far as this player looks after it. */
  step(dt: number, current: Current = this.water.current): void {
    this.join(this.loadsOf(this.ground.wash(dt, current)), dt)
    if (this.loads.length === 0) return
    this.loads = merged(this.loads.map((load) => this.sink(this.carry(load, dt), dt)).filter(({ volume }) => volume > TRACE))
    this.ground.tell()
  }

  /**
   * Another player looks after a dam, and this is what the stream took there in `dt` seconds: it clouds the water here as well. Where it
   * settles they tell, too, so nothing drifts here.
   */
  heard(taken: readonly Load[], dt: number): void {
    if (taken.length > 0) this.cloud(merged(taken).toSorted((a, b) => b.volume - a.volume).slice(0, MOST_CLOUDS), dt)
  }
  /** What another player's edits take from heaps, as long as the ground here is still what it was before them. */
  takenBy({ cells, deltas }: GroundEdits): readonly Load[] {
    const { change, cell: size } = this.ground
    return this.loadsOf(Array.from(cells, (cell, n) => ({ cell, volume: -deltas[n]! * size * size })).filter(({ cell, volume }) => volume > 0 && (change[cell] ?? 0) > 0))
  }

  /** Soil that came off something else than the ground. */
  add(x: number, z: number, volume: number, dt: number): void { this.join([{ x, z, volume }], dt) }

  private join(loads: readonly Load[], dt: number): void {
    if (loads.length === 0) return
    this.cloud(loads, dt)
    this.loads = [...this.loads, ...loads]
  }

  private cloud(loads: readonly Load[], dt: number): void {
    for (const { x, z, volume } of loads) this.silt.stir(x, z, MURKY.radius, clamp01(volume / dt / MURKY.volume))
  }

  private loadsOf(washed: readonly Washed[]): readonly Load[] {
    const { nz, minX, minZ, cell } = this.ground
    return merged(washed.map(({ cell: c, volume }) => ({ x: minX + (Math.floor(c / nz) + 0.5) * cell, z: minZ + ((c % nz) + 0.5) * cell, volume })))
  }

  /** On with the water, but not onto the bank. */
  private carry(load: Load, dt: number): Load {
    const { sim } = this.water
    const v = sim.velocityAt(load.x, load.z)
    const [x, z] = [load.x + v.x * dt, load.z + v.z * dt]
    return sim.depthAt(x, z) > ABOVE ? { ...load, x, z } : load
  }

  private sink(load: Load, dt: number): Load {
    const { sim } = this.water
    const v = sim.velocityAt(load.x, load.z)
    const slow = clamp01(1 - Math.hypot(v.x, v.z) / SINKING.below)
    const sinking = load.volume * Math.min(1, SINKING.share * slow * dt)
    const laid = this.ground.lay(load.x, load.z, sinking, (c) => Math.min(AT_ONCE, sim.depth[c]! - ABOVE))
    return { ...load, volume: (load.volume - laid) * (1 - DISSOLVED * dt) }
  }
}
