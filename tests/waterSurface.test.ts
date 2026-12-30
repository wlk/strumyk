import { beforeAll, describe, expect, it } from 'vitest'
import { QUALITY } from '../src/render/quality'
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
    const surface = new WaterSurface(water.sim, ground, new IceSheet(water.sim), new Silt(water.sim), { eachSpan: () => undefined }, QUALITY.low)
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
    const pools = new RainPools(sim, { isOutlet: (_, k) => k > nz - 5, catches: () => 1, isDug: () => false })
    const surface = new WaterSurface(sim, ground, new IceSheet(sim), new Silt(sim), pools, QUALITY.low)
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

  describe('when the map moves along with the eyes', () => {
    const FLOW = 0.02
    /** What a surface has written into its map, column by column of the grid. */
    interface Written { readonly from: number; readonly to: number; at(i: number): Float32Array }
    /** The maps of somebody whose eyes are at these places in turn, over water that rises, and looks this way along the stream. */
    const mapsOf = (places: readonly number[], ahead = 0): readonly Written[] => {
      const ground = new Ground({ minX: 0, maxX: 180 })
      const water = new StreamWater(ground)
      water.open(0, water.sim.nx, FLOW)
      water.settle(FLOW, 1)
      const { sim } = water
      const surface = new WaterSurface(sim, ground, new IceSheet(sim), new Silt(sim), { eachSpan: () => undefined }, QUALITY.low)
      return places.map((x) => {
        for (let n = 0; n < 4; n++) sim.step(1 / 60, FLOW * 3)
        sim.disturb(88, 0, 0.6, 0.05)
        surface.update(1, x, ahead)
        const { x: start, z: length } = shared.uWaterRect.value
        const [from, width] = [Math.round((start - sim.minX) / sim.cell), sim.nz * 4]
        const data = (surface.texture.image.data as Float32Array).slice()
        return { from, to: from + Math.round(length / sim.cell), at: (i) => data.subarray((i - from) * width, (i - from + 1) * width) }
      })
    }

    it('the water that is still in it does not change at once', () => {
      const places = [90, 90, 94, 99, 86, 78]
      const resting = mapsOf(places.map(() => 90))
      const moving = mapsOf(places)
      expect(new Set(moving.map(({ from }) => from)).size).toBeGreaterThan(3)
      // Columns that both maps have shown from the beginning.
      const [first, last] = [Math.max(...moving.map(({ from }) => from)) + 2, Math.min(...moving.map(({ to }) => to)) - 2]
      moving.forEach((map, n) => {
        for (let i = first; i < last; i++) expect(map.at(i), `column ${i} in picture ${n}`).toEqual(resting[n]!.at(i))
      })
    })

    it('it reaches further ahead of somebody who looks along the stream from above', () => {
      const reach = (ahead: number): readonly number[] => {
        const [{ from, to }] = mapsOf([90], ahead) as [Written]
        return [from, to].map((i) => Math.round(i * 0.1 - 90))
      }
      const [upstream, downstream, across] = [reach(-1), reach(1), reach(0)]
      expect(upstream[0]).toBeLessThan(-70)
      expect(upstream[1]).toBeGreaterThan(14)
      expect(downstream[1]).toBeGreaterThan(70)
      expect(Math.abs(across[0]! + across[1]!)).toBeLessThan(5)
    })
  })
})
