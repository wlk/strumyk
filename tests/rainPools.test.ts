import { beforeEach, describe, expect, it, vi } from 'vitest'
import { HollowFinder } from '../src/sim/hollows'
import { RainPools } from '../src/sim/rainPools'
import { WaterSim } from '../src/sim/waterSim'

const [NX, NZ, CELL] = [400, 60, 0.1]
const STREAM = 46
const DT = 1 / 60
/** Where the player is, and the two bowls beside the stream: one near them, one far away. */
const [HERE, NEAR, FAR] = [6, { i: 60, k: 20 }, { i: 330, k: 20 }] as const

const bowl = ({ i: i0, k: k0 }: { readonly i: number; readonly k: number }, radius: number, depth: number) => (i: number, k: number): number =>
  -depth * Math.max(0, 1 - ((i - i0) ** 2 + (k - k0) ** 2) / radius ** 2)

let water: WaterSim
let pools: RainPools
const depthOf = ({ i, k }: { readonly i: number; readonly k: number }): number => water.depth[i * NZ + k]!
/** Rain on the ground stays at `gathered` metres. The bed of the stream is dry: this is only about what stands beside it. */
const run = (seconds: number, gathered: number, x: number = HERE): void => {
  for (let t = 0; t < seconds; t += DT) {
    water.step(DT, 0)
    pools.update(DT, x, gathered)
  }
}
const looked = (): number => water.lo.reduce((sum, lo, i) => sum + Math.max(0, Math.min(water.hi[i]!, STREAM - 3) - lo + 1), 0)
const dig = (i0: number, i1: number, k0: number, k1: number, height: (i: number, k: number) => number): void => {
  for (let i = i0; i <= i1; i++) for (let k = k0; k <= k1; k++) water.bed[i * NZ + k] = height(i, k)
  water.stir(i0, i1)
  pools.reshape({ i0, i1, k0, k1 })
}

beforeEach(() => {
  const shapes = [bowl(NEAR, 9, 0.2), bowl(FAR, 9, 0.2)]
  water = new WaterSim({
    nx: NX, nz: NZ, cell: CELL, minX: 0, minZ: 0,
    bed: (x, z) => {
      const [i, k] = [Math.floor(x / CELL), Math.floor(z / CELL)]
      return k >= STREAM ? -0.3 - x * 0.004 : 1 - x * 0.004 + Math.min(...shapes.map((shape) => shape(i, k)))
    },
  })
  pools = new RainPools(water, { isOutlet: (_, k) => k >= STREAM, catches: ({ area }) => (area > 0.05 ? 1 : 0), isDug: () => false })
})

describe('rain in hollows', () => {
  it('what has gathered before somebody comes is there at once', () => {
    run(DT, 0.05)
    expect(depthOf(NEAR)).toBeGreaterThan(0.08)
    expect(depthOf(FAR)).toBeCloseTo(depthOf(NEAR), 2)
    // Beside them the ground is dry.
    expect(water.depth[60 * NZ + 34]!).toBe(0)
  })

  it('fills them slowly while it rains, to the brim and no further, and seeps away after it', () => {
    run(DT, 0)
    expect(depthOf(NEAR)).toBe(0)
    run(10, 1)
    const early = depthOf(NEAR)
    expect(early).toBeGreaterThan(0.01)
    expect(early).toBeLessThan(0.05)
    run(90, 1)
    const full = depthOf(NEAR)
    expect(full).toBeGreaterThan(0.17)
    expect(full).toBeLessThan(0.21)
    run(40, 0)
    expect(depthOf(NEAR)).toBeLessThan(full - 0.03)
    run(200, 0)
    expect(depthOf(NEAR)).toBe(0)
  })

  it('costs the solver nothing while it stands there', () => {
    run(1, 0.05)
    expect(looked()).toBe(0)
    water.disturb(6, 2, 0.4, 0.05)
    run(1, 0.05)
    expect(looked()).toBeGreaterThan(50)
    run(25, 0.05)
    expect(looked()).toBe(0)
  })

  it('a hole fills as well, wherever somebody digs it', () => {
    run(DT, 0.1)
    dig(100, 105, 20, 25, () => 0.6)
    run(3, 0.1)
    expect(water.depth[102 * NZ + 22]!).toBeGreaterThan(0.003)
    run(100, 0.1)
    expect(water.depth[102 * NZ + 22]!).toBeCloseTo(0.1, 2)
    expect(looked()).toBe(0)
  })

  it('a hole fills even while the stream carries soil away beside it all the time, and that costs no search for every crumb', () => {
    run(DT, 0.1)
    const searches = vi.spyOn(HollowFinder.prototype, 'find')
    dig(100, 105, 20, 25, () => 0.6)
    for (let t = 0; t < 12; t += 0.1) {
      dig(108, 109, 44, 45, () => -0.1 - t * 0.001)
      run(0.1, 0.1)
    }
    expect(water.depth[102 * NZ + 22]!).toBeGreaterThan(0.015)
    expect(searches.mock.calls.length).toBeLessThan(35)
    searches.mockRestore()
  })

  it('runs out through a trench to the stream, and does not come back', () => {
    run(1, 0.1)
    const before = depthOf(NEAR)
    dig(59, 61, 20, STREAM - 1, (_, k) => 0.76 - (k - 20) * 0.02)
    run(30, 0.1)
    expect(before).toBeGreaterThan(0.1)
    expect(depthOf(NEAR)).toBeLessThan(0.02)
  })

  it('runs out of a long trench wherever somebody cuts it open, also far from its deepest place', () => {
    // Fifteen metres long, and deepest at its left end.
    dig(30, 180, 20, 23, (i) => 0.4 + (i - 30) * 0.0002)
    run(DT, 0.1, 12)
    run(1, 0.1, 12)
    const middle = (): number => water.depth[120 * NZ + 21]!
    expect(middle()).toBeGreaterThan(0.08)
    dig(175, 178, 23, STREAM - 1, (_, k) => 0.36 - (k - 23) * 0.02)
    run(150, 0.1, 12)
    expect(middle()).toBeLessThan(0.04)
  })

  it('soil that somebody throws into it lifts the water', () => {
    run(1, 0.05)
    const level = water.surfaceAt(6.45, 2.05)!
    dig(56, 58, 18, 22, () => 0.95)
    run(3, 0.05)
    expect(water.surfaceAt(6.45, 2.05)!).toBeGreaterThan(level + 0.004)
  })

  it('no rain gathers where the ground takes it, and what somebody spilled there seeps away', () => {
    pools = new RainPools(water, { isOutlet: (_, k) => k >= STREAM, catches: () => 0, isDug: () => false })
    run(1, 0.1)
    expect(depthOf(NEAR)).toBe(0)
    for (const c of [60 * NZ + 20, 61 * NZ + 20, 60 * NZ + 21]) water.addWater(c, 0.1)
    run(5, 0.1)
    expect(depthOf(NEAR)).toBeGreaterThan(0.01)
    run(60, 0.1)
    expect(depthOf(NEAR)).toBe(0)
    expect(looked()).toBe(0)
  })

  it('what is left in the shallower part of a hollow seeps away as well', () => {
    dig(90, 94, 18, 22, () => 0.7)
    dig(95, 97, 18, 22, () => 0.9)
    dig(98, 102, 18, 22, () => 0.8)
    run(1, 0)
    for (let i = 98; i <= 102; i++) for (let k = 18; k <= 22; k++) water.addWater(i * NZ + k, 0.03)
    run(40, 0)
    expect(water.depth[100 * NZ + 20]!).toBe(0)
    expect(looked()).toBe(0)
  })

  it('leaves the stream alone where it has flooded a hollow', () => {
    run(1, 0)
    // The whole bank is under water, held by nothing but this test.
    for (let i = 40; i < 80; i++) for (let k = 0; k < NZ; k++) water.addWater(i * NZ + k, Math.max(0, 1.05 - water.bed[i * NZ + k]! - water.depth[i * NZ + k]!))
    const seeped = water.budget().seeped
    run(0.3, 0)
    expect(water.budget().seeped - seeped).toBeLessThan(0.001)
  })

  it('tells where water stands, for the picture', () => {
    run(1, 0.05)
    const columns = new Set<number>()
    pools.eachSpan(0, NX, (i, from, to) => {
      columns.add(i)
      expect(from).toBeLessThanOrEqual(to)
    })
    expect(columns.has(60)).toBe(true)
    expect(columns.has(330)).toBe(true)
    expect(columns.has(200)).toBe(false)
    const near: number[] = []
    pools.eachSpan(0, 200, (i) => near.push(i))
    expect(Math.max(...near)).toBeLessThan(80)
    run(DT, 0, HERE)
    run(250, 0)
    let left = 0
    pools.eachSpan(0, 200, () => left++)
    expect(left).toBe(0)
  })
})
