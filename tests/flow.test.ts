import { beforeAll, describe, expect, it } from 'vitest'
import { loadRapier } from '../src/physics/physicsWorld'
import { StreamProfile } from '../src/sim/streamProfile'
import { BED_HOLLOW, bedHeight, centerZ } from '../src/world/stream'
import { INFLOW, streamScene } from './streamScene'

beforeAll(loadRapier)

/** Long enough that a change at the source would need minutes to get to the lower end. */
const [FROM, TO] = [4, 92]
const PLACES = [30, 50, 70, 86]

describe('the flow setting', () => {
  it('more flow is higher and faster everywhere within seconds', () => {
    const { water, run } = streamScene(FROM, TO)
    const before = PLACES.map((x) => water.sim.depthAt(x, centerZ(x)))
    for (let t = 0; t < 4; t++) run(1, INFLOW * (1.5 + t * 0.5))
    run(6, INFLOW * 3)
    PLACES.forEach((x, i) => {
      expect(water.sim.depthAt(x, centerZ(x)), `depth at ${x}`).toBeGreaterThan(before[i]! * 1.3)
      const share = water.sim.dischargeAt(x) / (INFLOW * 3)
      expect(share, `flow at ${x}`).toBeGreaterThan(0.5)
      expect(share, `flow at ${x}`).toBeLessThan(2)
    })
  })

  it('less flow is lower and slower, but the stream does not run dry', () => {
    const { water, run } = streamScene(FROM, TO)
    const before = PLACES.map((x) => water.sim.depthAt(x, centerZ(x)))
    run(10, INFLOW * 0.2)
    PLACES.forEach((x, i) => {
      const depth = water.sim.depthAt(x, centerZ(x))
      expect(depth, `depth at ${x}`).toBeLessThan(before[i]! * 0.85)
      expect(depth, `depth at ${x}`).toBeGreaterThan(0.002)
      expect(water.sim.dischargeAt(x), `flow at ${x}`).toBeLessThan(INFLOW * 0.7)
    })
  })

  it('a puddle on the bank does not grow when the stream rises', () => {
    const { water, run, ground } = streamScene(FROM, TO)
    const [x, z] = [50, centerZ(50) + 5]
    for (let i = 0; i < 6; i++) ground.dig(x, z)
    const cell = water.sim.indexAt(x, z)
    water.sim.addWater(cell, 0.05)
    run(0.5)
    const before = water.sim.depth[cell]!
    expect(before).toBeGreaterThan(0.001)
    for (let t = 0; t < 4; t++) run(0.5, INFLOW * (1.5 + t))
    expect(water.sim.depth[cell]!).toBeLessThan(before * 1.05)
  })

  it('stays as it is when nothing changes', () => {
    const { water, run } = streamScene(FROM, TO)
    const volume = water.sim.volume()
    run(5)
    expect(water.sim.volume() / volume).toBeGreaterThan(0.95)
    expect(water.sim.volume() / volume).toBeLessThan(1.05)
  })
})

describe('StreamProfile', () => {
  const columns = { nx: 2400, minX: -60, cell: 0.1 }
  const profile = new StreamProfile(columns)
  it('never rises downstream and is always above the bed', () => {
    const levels = profile.levels(0.02)
    for (let i = 1; i < levels.length; i++) {
      expect(levels[i]!).toBeLessThanOrEqual(levels[i - 1]!)
      expect(levels[i]!).toBeGreaterThan(bedHeight(columns.minX + (i + 0.5) * columns.cell) - BED_HOLLOW)
    }
  })

  it('is higher with more water, and a pond only as much as its outlet', () => {
    const [low, high] = [profile.levels(0.01), profile.levels(0.06)]
    const rise = (x: number): number => { const i = Math.round((x - columns.minX) / columns.cell); return high[i]! - low[i]! }
    expect(rise(70)).toBeGreaterThan(0.02)
    expect(rise(128)).toBeCloseTo(rise(134), 2)
    expect(rise(128)).toBeLessThan(0.12)
  })

  it('is lower above the mouth of a side brook, and below it as without one', () => {
    const joined = new StreamProfile({ ...columns, brooks: [{ mouth: 40, share: 0.3 }] }).levels(0.02)
    const alone = profile.levels(0.02)
    const at = (x: number): number => Math.round((x - columns.minX) / columns.cell)
    expect(alone[at(20)]! - joined[at(20)]!).toBeGreaterThan(0.005)
    expect(joined[at(60)]!).toBe(alone[at(60)]!)
  })
})
