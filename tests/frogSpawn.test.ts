import { beforeAll, describe, expect, it } from 'vitest'
import { levelDistance } from '../src/core/math'
import { Spawn } from '../src/sim/frogs/spawn'
import { StreamWater } from '../src/sim/streamWater'
import type { WaterSim } from '../src/sim/waterSim'
import { Ground } from '../src/world/ground'
import { extentOf } from '../src/world/places'
import { BEAVER_DAM } from '../src/world/stream'
import { lifeIn, pond } from './frogPond'

const INFLOW = 0.024
/** A stretch of the real stream as it is in spring. */
const stretch = (from: number, to: number): WaterSim => {
  const water = new StreamWater(new Ground({ minX: from, maxX: to }))
  water.open(0, water.sim.nx, INFLOW)
  water.settle(INFLOW, 5)
  return water.sim
}
/** Somebody walks along the whole stretch. */
const found = (sim: WaterSim, spring = true): Spawn => {
  const spawn = new Spawn(sim)
  spawn.configure(spring ? lifeIn('spring') : lifeIn('summer'))
  for (let x = sim.minX - 10; x < sim.minX + sim.nx * sim.cell + 10; x += 0.25) spawn.lookAround(x)
  return spawn
}

describe('spawn', () => {
  let beavers: WaterSim
  // The dam has to be there, or there is no pond.
  beforeAll(() => { beavers = stretch(BEAVER_DAM.x - 40, BEAVER_DAM.x + 8) }, 60_000)

  it('a few clumps of it float in shallow still water', () => {
    const { clumps } = found(beavers)
    expect(clumps.length).toBeGreaterThan(2)
    expect(clumps.length).toBeLessThan(40)
    for (const { x, z, radius } of clumps) {
      const { x: vx, z: vz } = beavers.velocityAt(x, z)
      expect(Math.hypot(vx, vz)).toBeLessThan(0.06)
      expect(beavers.depthAt(x, z)).toBeGreaterThan(0.05)
      expect(beavers.depthAt(x, z)).toBeLessThan(0.4)
      expect(radius).toBeGreaterThan(0.03)
      expect(radius).toBeLessThan(0.12)
    }
  })

  it('lies in the same places for everybody', () => {
    expect(found(beavers).clumps).toEqual(found(beavers).clumps)
  })

  it('lies side by side in one place, as frogs lay it, and not all over the pond', () => {
    const { clumps } = found(beavers)
    const alone = clumps.filter((one) => clumps.every((other) => other === one || levelDistance(one, other) > 0.6))
    expect(alone.length).toBeLessThan(clumps.length / 2)
  })

  it('is not in the current of the brook', () => {
    const [brookFrom] = extentOf('meadow')
    expect(found(stretch(brookFrom + 5, brookFrom + 35)).clumps).toEqual([])
  })

  it('is not where the water has only not begun to flow yet', () => {
    // Somebody arrives all at once, and looks around while the stream is still filling its bed.
    const [from] = extentOf('floodplain')
    const water = new StreamWater(new Ground({ minX: from, maxX: from + 40 }))
    const spawn = new Spawn(water.sim)
    spawn.configure(lifeIn('spring'))
    water.open(0, water.sim.nx, INFLOW)
    for (let looks = 0; looks < 60; looks++) {
      spawn.lookAround(from + 20)
      water.settle(INFLOW, 0.25)
    }
    expect(spawn.clumps).toEqual([])
  })

  it('can be in a puddle in the forest, away from the stream', () => {
    // Many of them, because only some are chosen.
    const bed = (x: number, z: number): number => Math.min(0.3, 0.12 * Math.hypot((((x % 5) + 5) % 5) - 2.5, (((z % 5) + 5) % 5) - 2.5) ** 2 - 0.16)
    expect(found(pond(bed).water).clumps.length).toBeGreaterThan(0)
  })

  it('is there only in spring, and in the same places when it comes back', () => {
    expect(found(beavers, false).clumps).toEqual([])
    const spawn = found(beavers)
    const { clumps } = spawn
    spawn.configure(null)
    expect(spawn.clumps).toEqual([])
    spawn.configure(lifeIn('spring'))
    expect(spawn.clumps).toEqual(clumps)
  })
})
