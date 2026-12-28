import { describe, expect, it } from 'vitest'
import { Silt } from '../src/sim/silt'
import { WaterSim } from '../src/sim/waterSim'

const STEP = 1 / 60
const INFLOW = 0.02

/** A pond with a dry bank on one side: the bed rises steeply from x = 3 on. */
const pond = () => {
  const sim = new WaterSim({ nx: 40, nz: 40, cell: 0.1, minX: 0, minZ: 0, bed: (x) => (x > 3 ? 1 : 0), seepage: 0, closed: true })
  sim.fillTo(0.2)
  return { sim, silt: new Silt(sim) }
}

/** A straight ditch that runs along +x. */
const ditch = () => {
  const sim = new WaterSim({ nx: 400, nz: 16, cell: 0.1, minX: 0, minZ: 0, bed: (x, z) => -x * 0.01 + Math.abs(z - 0.8) * 0.4 })
  for (let i = 0; i < 400; i++) sim.addWater(i * 16 + 8, 0.15)
  const silt = new Silt(sim)
  const run = (seconds: number): void => {
    for (let t = 0; t < seconds; t += STEP) {
      sim.step(STEP, INFLOW)
      silt.update(STEP)
    }
  }
  run(15)
  return { sim, silt, run }
}

/** All the silt in the water, and where its middle is along x. */
const cloud = (silt: Silt, sim: WaterSim) => {
  let [all, along] = [0, 0]
  silt.cloud.forEach((here, c) => { all += here; along += here * (sim.minX + (Math.floor(c / sim.nz) + 0.5) * sim.cell) })
  return { all, x: all > 0 ? along / all : Number.NaN }
}

describe('silt that is stirred up', () => {
  it('clouds the water around the place, most in the middle, and not the dry bank', () => {
    const { silt } = pond()
    expect(silt.murky).toBe(false)
    silt.stir(2.8, 2, 0.5, 0.8)
    expect(silt.murky).toBe(true)
    expect(silt.at(2.8, 2)).toBeGreaterThan(0.6)
    expect(silt.at(2.5, 2)).toBeGreaterThan(0)
    expect(silt.at(2.5, 2)).toBeLessThan(silt.at(2.8, 2))
    expect(silt.at(2, 2)).toBe(0)
    expect(silt.at(3.15, 2)).toBe(0)
  })

  it('more stirring makes the water muddier, but never more than mud', () => {
    const { silt } = pond()
    silt.stir(1.5, 2, 0.4, 0.3)
    const once = silt.at(1.5, 2)
    silt.stir(1.5, 2, 0.4, 0.3)
    expect(silt.at(1.5, 2)).toBeGreaterThan(once * 1.5)
    for (let n = 0; n < 10; n++) silt.stir(1.5, 2, 0.4, 0.9)
    expect(silt.at(1.5, 2)).toBeLessThanOrEqual(1)
  })

  it('nothing happens on dry ground, outside the water, or with no force at all', () => {
    const { silt } = pond()
    silt.stir(3.5, 2, 0.3, 1)
    silt.stir(-5, 2, 0.3, 1)
    silt.stir(1.5, 2, 0.3, 0)
    expect(silt.murky).toBe(false)
    expect(silt.at(-5, 2)).toBe(0)
  })

  it('in still water the cloud stays where it is, spreads a little, sinks and is gone after a minute or two', () => {
    // The bed goes on giving off silt for the first seconds, so the middle stays muddy for that long.
    const { sim, silt } = pond()
    silt.stir(1.5, 2, 0.6, 1)
    const wait = (seconds: number): void => { for (let t = 0; t < seconds; t += STEP) silt.update(STEP) }
    const before = { ...cloud(silt, sim), middle: silt.at(1.5, 2), changes: silt.changes }
    expect(silt.at(2.15, 2)).toBe(0)
    wait(5)
    expect(silt.changes).toBeGreaterThan(before.changes)
    expect(cloud(silt, sim).x).toBeCloseTo(before.x, 1)
    expect(silt.at(1.5, 2)).toBeGreaterThan(before.middle * 0.3)
    expect(silt.at(2.15, 2)).toBeGreaterThan(0)
    wait(10)
    const settling = cloud(silt, sim).all
    wait(15)
    expect(cloud(silt, sim).all).toBeLessThan(settling * 0.6)
    expect(silt.at(1.5, 2)).toBeLessThan(before.middle * 0.3)
    wait(90)
    expect(silt.murky).toBe(false)
    expect(cloud(silt, sim).all).toBe(0)
    const settled = silt.changes
    wait(2)
    expect(silt.changes).toBe(settled)
  })

  it('the stream takes the cloud along, and leaves clear water behind', () => {
    const { sim, silt, run } = ditch()
    const speed = sim.velocityAt(10, 0.8).x
    expect(speed).toBeGreaterThan(0.1)
    silt.stir(10, 0.8, 0.4, 1)
    const before = cloud(silt, sim)
    run(4)
    const after = cloud(silt, sim)
    expect(after.x - before.x).toBeGreaterThan(speed * 4 * 0.5)
    expect(after.x - before.x).toBeLessThan(speed * 4 * 1.6)
    expect(silt.at(10 + (after.x - before.x), 0.8)).toBeGreaterThan(0.05)
    run(8)
    expect(silt.at(10, 0.8)).toBe(0)
    expect(silt.at(9, 0.8)).toBe(0)
  })

  it('a churned bed goes on clouding the water that flows over it for a few seconds, not for long', () => {
    const { sim, silt, run } = ditch()
    silt.stir(10, 0.8, 0.4, 1)
    // By now the first cloud is a good way downstream.
    run(2.5)
    expect(sim.velocityAt(10, 0.8).x * 2.5).toBeGreaterThan(0.6)
    expect(silt.at(10, 0.8)).toBeGreaterThan(0.03)
    run(10)
    expect(silt.at(10, 0.8)).toBe(0)
    run(120)
    expect(silt.murky).toBe(false)
  })

  it('somebody who stamps about for ever does not keep the whole bed churned up: the places from before calm down first', () => {
    const { silt, run } = ditch()
    silt.stir(10, 0.8, 0.4, 1)
    for (let n = 0; n < 2000; n++) silt.stir(30 + (n % 50) * 0.1, 0.8, 0.4, 1)
    run(2.5)
    expect(silt.at(10, 0.8)).toBeLessThan(0.01)
    expect(silt.at(32, 0.8)).toBeGreaterThan(0.1)
  })

  it('two clouds far apart do not make the water between them muddy', () => {
    const { silt, run } = ditch()
    silt.stir(5, 0.8, 0.3, 1)
    silt.stir(30, 0.8, 0.3, 1)
    run(2)
    expect(silt.at(18, 0.8)).toBe(0)
    expect(silt.murky).toBe(true)
  })
})
