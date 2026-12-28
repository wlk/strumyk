import { beforeAll, describe, expect, it } from 'vitest'
import { shared } from '../src/render/shaderKit'
import { WaterSurface } from '../src/render/waterSurface'
import { loadRapier } from '../src/physics/physicsWorld'
import { IceSheet } from '../src/sim/iceSheet'
import { RainPools } from '../src/sim/rainPools'
import { Silt } from '../src/sim/silt'
import { StreamWater } from '../src/sim/streamWater'
import { WaterSim } from '../src/sim/waterSim'
import { Ground } from '../src/world/ground'
import { WORLD } from '../src/world/stream'

beforeAll(loadRapier)

const LAKE = 636
/** Spring, thick rain and the strongest flow. */
const FLOOD = 0.37

describe('the surface of the water', () => {
  it('reaches from shore to shore and to the end of the lake, however much water there is', () => {
    const ground = new Ground({ minX: 540, maxX: WORLD.maxX })
    const water = new StreamWater(ground)
    water.open(0, water.sim.nx, FLOOD)
    water.settle(FLOOD, 1)
    const surface = new WaterSurface(water.sim, ground, new IceSheet(water.sim), new Silt(water.sim), { eachSpan: () => undefined }, 64)
    surface.update(1, LAKE)
    const { sim } = water
    const { index, drawRange } = surface.mesh.geometry
    const used = (index!.array as Uint32Array).subarray(0, drawRange.count)
    const drawn = new Set(used)
    const { x: start, z: length } = shared.uWaterRect.value
    const [first, columns] = [Math.round((start - sim.minX) / sim.cell), Math.round(length / sim.cell)]
    let missing = 0
    let wet = 0
    for (let i = first + 4; i < Math.min(sim.nx, first + columns) - 4; i++) for (let k = 4; k < sim.nz - 4; k++) {
      if (sim.depth[i * sim.nz + k]! < 0.02) continue
      wet++
      if (!drawn.has((i - first) * sim.nz + k)) missing++
    }
    expect(wet).toBeGreaterThan(100_000)
    expect(missing).toBe(0)
  })

  it('puddles beside the stream are in the picture while they rest, each part of them once, and gone when they are dry', () => {
    const ground = new Ground({ minX: 0, maxX: 20 })
    const { nx, nz, cell, minX, minZ } = ground
    const sim = new WaterSim({ nx, nz, cell, minX, minZ, bed: (x, z) => 1 - 0.2 * Math.max(0, 1 - (x - 10) ** 2 - (z + 6) ** 2) })
    const pools = new RainPools(sim, { isOutlet: (_, k) => k > nz - 5, gathers: () => true, isDug: () => false })
    const surface = new WaterSurface(sim, ground, new IceSheet(sim), new Silt(sim), pools, 64)
    const quads = (): readonly string[] => {
      const { index, drawRange } = surface.mesh.geometry
      const used = (index!.array as Uint32Array).subarray(0, drawRange.count)
      return Array.from({ length: used.length / 3 }, (_, n) => used.subarray(n * 3, n * 3 + 3).join())
    }
    pools.update(1 / 60, 10, 0.05)
    expect(sim.hi.every((row) => row === -1), 'the water rests').toBe(true)
    surface.update(1, 10)
    const puddle = quads()
    expect(puddle.length).toBeGreaterThan(200)
    expect(new Set(puddle).size).toBe(puddle.length)
    // Awake, it is found twice: as moving water and as a puddle.
    sim.disturb(10, -6, 0.3, 0.02)
    sim.step(1 / 60, 0)
    surface.update(1, 10)
    expect(new Set(quads()).size).toBe(quads().length)
    expect(quads().length).toBeGreaterThan(200)
    for (let t = 0; t < 200; t += 0.25) pools.update(0.25, 10, 0)
    surface.update(1, 10)
    expect(quads()).toEqual([])
  })
})
