import { describe, expect, it } from 'vitest'
import { cubeRoot } from '../src/sim/faces'
import { WaterSim } from '../src/sim/waterSim'

const G = 9.81
/** Straight trapezoid-free channel: flat floor of `width` cells between tall walls. */
const channel = (nx: number, nz: number, slope: number, width: number, manning = 0.045) =>
  new WaterSim({
    nx, nz, cell: 0.1, minX: 0, minZ: 0, manning, seepage: 0,
    bed: (x, z) => -slope * x + (Math.abs(z - (nz * 0.1) / 2) < (width * 0.1) / 2 ? 0 : 2),
  })

const run = (sim: WaterSim, seconds: number, inflow = 0) => {
  for (let t = 0; t < seconds; t += 1 / 60) sim.step(1 / 60, inflow)
}

describe('splashes', () => {
  it('move water outward but never create any, not even in a puddle or with a nonsense amount', () => {
    for (const [level, amount] of [[0.012, 0.08], [0.2, 0.08], [0.012, -0.05], [0.2, -0.05]] as const) {
      const sim = new WaterSim({ nx: 40, nz: 40, cell: 0.1, minX: 0, minZ: 0, bed: (x, z) => Math.hypot(x - 2, z - 2) * 0.05, seepage: 0, closed: true })
      sim.fillTo(level)
      const volume = sim.volume()
      sim.disturb(2, 2, 0.3, amount)
      expect(Math.min(...sim.depth)).toBeGreaterThanOrEqual(0)
      expect(sim.volume()).toBeCloseTo(volume, 6)
      sim.disturb(2, 2, 0.05, amount)
      expect(sim.volume()).toBeCloseTo(volume, 6)
    }
  })

  it('leave a hollow in the middle', () => {
    const sim = new WaterSim({ nx: 40, nz: 40, cell: 0.1, minX: 0, minZ: 0, bed: () => 0, closed: true })
    sim.fillTo(0.2)
    sim.disturb(2, 2, 0.3, 0.05)
    expect(sim.depthAt(2, 2)).toBeLessThan(0.17)
    expect(sim.depthAt(2.3, 2)).toBeGreaterThan(0.2)
  })
})

describe('shortcuts of the solver', () => {
  it('approximates the cube root closely enough', () => {
    for (const x of [1e-4, 0.0008, 0.01, 0.13, 0.5, 1, 3.7]) expect(cubeRoot(x) / Math.cbrt(x)).toBeCloseTo(1, 3)
  })

  it('keeps a steady stream steady when only the part near the player runs at full pace', () => {
    const make = () => new WaterSim({ nx: 1600, nz: 16, cell: 0.1, minX: 0, minZ: 0, bed: (x, z) => -x * 0.01 + Math.abs(z - 0.8) * 0.4 })
    const [all, near] = [make(), make()]
    const run = (sim: WaterSim, seconds: number) => { for (let t = 0; t < seconds; t += 1 / 60) sim.step(1 / 60, 0.02) }
    for (const sim of [all, near]) {
      for (let i = 0; i < 1600; i++) sim.addWater(i * 16 + 8, 0.15)
      run(sim, 25)
    }
    near.focusOn(80)
    run(all, 12)
    run(near, 12)
    for (const x of [10, 30, 40, 80, 120, 130, 155]) expect(near.depthAt(x, 0.8)).toBeCloseTo(all.depthAt(x, 0.8), 2)
    expect(near.depthAt(80, 0.8)).toBeGreaterThan(0.03)
  })

  it('has the water of a side brook below its mouth, wherever the player is', () => {
    const inflow = 0.2
    const flowAt = (focus: number, share: number): ((x: number) => number) => {
      const springs = share > 0 ? [{ x: 20, z: 4, radius: 0.5, share }] : []
      const sim = new WaterSim({ nx: 320, nz: 16, cell: 0.5, minX: 0, minZ: 0, seepage: 0, springs, bed: (x, z) => -x * 0.01 + Math.abs(z - 4) * 0.1 })
      for (let i = 0; i < 320; i++) for (let k = 6; k < 10; k++) sim.addWater(i * 16 + k, 0.2)
      sim.focusOn(focus)
      run(sim, 100, inflow)
      return (x) => sim.dischargeAt(x) / inflow
    }
    const near = flowAt(10, 0.3)
    expect(near(10), 'above it').toBeCloseTo(0.7, 1)
    expect(near(30), 'below it').toBeCloseTo(1, 1)
    // From there the spring is too far away to run.
    const [far, alone] = [flowAt(140, 0.3), flowAt(140, 0)]
    expect(far(80) / alone(80), 'far below it').toBeCloseTo(1, 2)
  })

  it('fills the pool behind a dam near the player just as fast', () => {
    const make = () => new WaterSim({ nx: 1300, nz: 16, cell: 0.1, minX: 0, minZ: 0, bed: (x, z) => -x * 0.02 + Math.abs(z - 0.8) * 0.4 + (Math.abs(x - 70) < 0.3 ? 0.25 : 0) })
    const pools = [null, 65].map((focus) => {
      const sim = make()
      for (let i = 0; i < 1300; i++) sim.addWater(i * 16 + 8, 0.12)
      sim.focusOn(focus)
      return Array.from({ length: 3 }, () => { run(sim, 8, 0.02); return sim.depthAt(69, 0.8) })
    })
    pools[0]!.forEach((depth, n) => expect(pools[1]![n]! / depth, `after ${(n + 1) * 8} s`).toBeCloseTo(1, 1))
  })
})

describe('WaterSim', () => {
  it('keeps a lake at rest still', () => {
    const sim = new WaterSim({
      nx: 40, nz: 40, cell: 0.1, minX: 0, minZ: 0, manning: 0.04, seepage: 0, closed: true,
      bed: (x, z) => 0.4 * Math.hypot(x - 2, z - 2) ** 2,
    })
    sim.fillTo(0.5)
    const before = sim.volume()
    run(sim, 5)
    expect(sim.volume()).toBeCloseTo(before, 4)
    expect(sim.maxSpeed()).toBeLessThan(0.002)
  })

  it('reaches Manning normal depth in a uniform channel', () => {
    const sim = channel(200, 14, 0.02, 10)
    const inflow = 0.02
    run(sim, 60, inflow)
    const q = inflow / 1.0
    const expected = ((q * 0.045) / Math.sqrt(0.02)) ** 0.6
    expect(sim.depthAt(10, 0.7)).toBeGreaterThan(expected * 0.85)
    expect(sim.depthAt(10, 0.7)).toBeLessThan(expected * 1.15)
    expect(sim.velocityAt(10, 0.7).x).toBeGreaterThan(0.2)
  })

  it('conserves mass: inflow equals storage change plus outflow', () => {
    const sim = channel(120, 14, 0.01, 10)
    run(sim, 40, 0.02)
    const { inflow, outflow, seeped } = sim.budget()
    expect(sim.volume()).toBeCloseTo(inflow - outflow - seeped, 3)
    expect(outflow).toBeGreaterThan(0.1)
  })

  it('a solid dam pools water up to its crest and then overflows', () => {
    const sim = channel(120, 14, 0.01, 10)
    run(sim, 30, 0.02)
    const x = 8
    const natural = sim.depthAt(x - 0.4, 0.7)
    sim.setBlockage((add) => {
      for (let k = 0; k < 14; k++) for (let i = 0; i < 2; i++) add(80 + i, k, 0, 0.2, 0.98)
    })
    run(sim, 12, 0.02)
    const early = sim.outflowRate()
    expect(sim.depthAt(x - 0.4, 0.7)).toBeGreaterThan(natural * 1.6)
    expect(early).toBeLessThan(0.012)
    run(sim, 90, 0.02)
    expect(sim.depthAt(x - 0.4, 0.7)).toBeGreaterThan(0.19)
    expect(sim.depthAt(x - 0.4, 0.7)).toBeLessThan(0.32)
    expect(sim.outflowRate()).toBeGreaterThan(0.018)
    sim.setBlockage(() => undefined)
    run(sim, 40, 0.02)
    expect(sim.depthAt(x - 0.4, 0.7)).toBeLessThan(natural * 1.25)
  })

  it('a loose stick dam holds back less water than a solid one', () => {
    const level = (solidity: number) => {
      const sim = channel(100, 14, 0.01, 10)
      run(sim, 20, 0.02)
      sim.setBlockage((add) => { for (let k = 0; k < 14; k++) add(70, k, 0, 0.3, solidity) })
      run(sim, 40, 0.02)
      return sim.depthAt(6.6, 0.7)
    }
    expect(level(0.5)).toBeLessThan(level(0.98) * 0.7)
  })

  it('tells the same velocities for a whole column as for single cells', () => {
    const sim = new WaterSim({ nx: 60, nz: 16, cell: 0.1, minX: 0, minZ: 0, bed: (x, z) => -x * 0.05 + Math.abs(z - 0.8) * 0.4 })
    run(sim, 6, 0.03)
    const [column, single] = [new Float32Array(32), [0, 0]]
    for (const i of [5, 30, 50]) {
      sim.columnVelocity(i, 0, 15, column)
      for (let k = 0; k < 16; k++) {
        sim.cellVelocity(i * 16 + k, single)
        expect(column[k * 2]!).toBeCloseTo(single[0]!, 5)
        expect(column[k * 2 + 1]!).toBeCloseTo(single[1]!, 5)
      }
    }
    expect(sim.maxSpeed()).toBeGreaterThan(0.1)
  })

  it('leaves water alone when an object hangs above it', () => {
    const sim = channel(100, 14, 0.01, 10)
    run(sim, 90, 0.02) // long enough to be steady before measuring
    const before = sim.depthAt(6.6, 0.7)
    sim.setBlockage((add) => { for (let k = 0; k < 14; k++) add(70, k, 0.4, 0.8, 1) })
    run(sim, 10, 0.02)
    expect(sim.depthAt(6.6, 0.7)).toBeCloseTo(before, 2)
  })

  it('stays finite and non-negative under random blockage and disturbance', () => {
    const sim = channel(100, 30, 0.02, 24)
    let seed = 1
    const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
    for (let round = 0; round < 25; round++) {
      sim.setBlockage((add) => {
        for (let n = 0; n < 60; n++) add(Math.floor(random() * 100), Math.floor(random() * 30), random() * 0.2, random() * 0.7, random())
      })
      sim.disturb(random() * 10, random() * 3, 0.3, 0.05)
      run(sim, 0.7, 0.08)
    }
    for (const d of sim.depth) if (!(d >= 0 && d < 5)) throw new Error(`bad depth ${d}`)
    expect(sim.maxSpeed()).toBeLessThan(Math.sqrt(G * 2) * 2)
  })
})
