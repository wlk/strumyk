import { beforeAll, describe, expect, it } from 'vitest'
import { shared } from '../src/render/shaderKit'
import { WaterSurface } from '../src/render/waterSurface'
import { loadRapier } from '../src/physics/physicsWorld'
import { IceSheet } from '../src/sim/iceSheet'
import { Silt } from '../src/sim/silt'
import { StreamWater } from '../src/sim/streamWater'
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
    const surface = new WaterSurface(water.sim, ground, new IceSheet(water.sim), new Silt(water.sim), 64)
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
})
