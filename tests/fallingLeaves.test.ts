import { describe, expect, it } from 'vitest'
import { createRandom } from '../src/core/random'
import type { Sole } from '../src/player/soles'
import { FallingLeaves, type Air, type Below, type LeafNow } from '../src/sim/leafFall/fallingLeaves'

const PICTURE = 1 / 60
const STILL: Air = { windX: 0, windZ: 0, wetness: 0, snowCover: 0 }
const LEVEL: Below = { bedAt: () => 0, solidBelow: () => null, surfaceAt: () => null, velocityAt: () => ({ x: 0, z: 0 }) }
const FROM = 8

/** So many leaves that let go 8 m above the ground, all at the same place. */
const leaves = (count: number, below: Partial<Below> = {}, from = FROM) => {
  const falling = new FallingLeaves(count, { ...LEVEL, ...below }, createRandom(5))
  for (let n = 0; n < count; n++) falling.letGo(0, from, 0)
  return falling
}
const wait = (falling: FallingLeaves, seconds: number, air = STILL, each: () => void = () => {}) => {
  for (let t = 0; t < seconds; t += PICTURE) {
    falling.step(PICTURE, air)
    each()
  }
}
const mean = (values: readonly number[]) => values.reduce((a, b) => a + b, 0) / values.length

describe('a leaf in the air', () => {
  it('sinks slowly, not faster than somebody walks, and in the end it lies on the ground', () => {
    const falling = leaves(60)
    wait(falling, 3)
    expect(falling.inAir).toBe(60)
    const heights = falling.all().map(({ y }) => y)
    expect(mean(heights)).toBeGreaterThan(FROM - 3 * 1.5)
    expect(mean(heights)).toBeLessThan(FROM - 3 * 0.5)
    wait(falling, 15)
    expect(falling.inAir).toBe(0)
    expect(falling.lying).toBe(60)
    for (const { y } of falling.all()) expect(y).toBeCloseTo(0, 1)
  })

  it('never goes through the ground', () => {
    const falling = leaves(60, { bedAt: (x) => x * 0.4 })
    wait(falling, 20, STILL, () => {
      for (const { x, y } of falling.all()) expect(y).toBeGreaterThan(x * 0.4 - 0.03)
    })
  })

  it('does not come straight down: it swings, slides and circles, each one in its own way', () => {
    const falling = leaves(40)
    const ways: LeafNow[][] = Array.from({ length: 40 }, () => [])
    wait(falling, 5, STILL, () => falling.all().forEach((leaf, n) => ways[n]!.push(leaf)))
    const wide = ways.map((way) => Math.hypot(Math.max(...way.map(({ x }) => x)) - Math.min(...way.map(({ x }) => x)), Math.max(...way.map(({ z }) => z)) - Math.min(...way.map(({ z }) => z))))
    expect(Math.min(...wide)).toBeGreaterThan(0.15)
    expect(Math.max(...wide)).toBeLessThan(6)
    // They turn over or tip as well: the side that was up does not stay up.
    const tipped = ways.map((way) => Math.min(...way.map(({ upright }) => upright)))
    expect(Math.max(...tipped)).toBeLessThan(0.97)
    expect(tipped.some((least) => least < 0)).toBe(true)
  })

  it('moves smoothly: no jump from one picture to the next, neither when it lets go nor when it lands', () => {
    const falling = leaves(40, {}, 3)
    let before = falling.all()
    wait(falling, 8, STILL, () => {
      const now = falling.all()
      now.forEach(({ x, y, z }, n) => expect(Math.hypot(x - before[n]!.x, y - before[n]!.y, z - before[n]!.z)).toBeLessThan(0.075))
      before = now
    })
  })

  it('goes with the wind, and falls faster when it is wet', () => {
    const [calm, windy, wet] = [leaves(60), leaves(60), leaves(60)]
    wait(calm, 4)
    wait(windy, 4, { ...STILL, windX: 1.5 })
    wait(wet, 4, { ...STILL, wetness: 1 })
    expect(mean(windy.all().map(({ x }) => x))).toBeGreaterThan(mean(calm.all().map(({ x }) => x)) + 3)
    expect(mean(wet.all().map(({ y }) => y))).toBeLessThan(mean(calm.all().map(({ y }) => y)) - 0.5)
  })
})

describe('a leaf that meets a wall of rock', () => {
  /** The foot of it is at x = 0.2, and it is so high and so steep, metres and rise per run. */
  const [FOOT, HIGH, STEEP] = [0.2, 4, 4]
  const wall = (x: number): number => Math.min(HIGH, Math.max(0, x - FOOT) * STEEP)
  /** Many let go all along it. */
  const along = (count: number): FallingLeaves => {
    const falling = new FallingLeaves(count, { ...LEVEL, bedAt: wall }, createRandom(5))
    for (let n = 0; n < count; n++) falling.letGo(-0.4 + (2.2 * n) / count, HIGH + 1.5, 0)
    return falling
  }

  it('slides down to its foot, and does not hang there', () => {
    const falling = along(200)
    wait(falling, 20)
    expect(falling.lying).toBe(200)
    const heights = falling.all().map(({ y }) => y)
    expect(heights.filter((y) => y > 0.12 && y < HIGH - 0.12)).toEqual([])
    // Some came down above it, and most below.
    expect(heights.filter((y) => y > 1).length).toBeGreaterThan(10)
    expect(heights.filter((y) => y < 1).length).toBeGreaterThan(80)
  })

  it('does not climb it when it swings against it, nor jump, nor go into the rock', () => {
    const falling = along(120)
    let before = falling.all()
    wait(falling, 15, STILL, () => {
      const now = falling.all()
      now.forEach(({ x, y, z }, n) => {
        const then = before[n]!
        expect(Math.hypot(x - then.x, y - then.y, z - then.z)).toBeLessThan(0.09)
        expect(y).toBeGreaterThan(wall(x) - 0.03)
      })
      before = now
    })
  })
})

describe('a leaf that has come down', () => {
  it('stays on a bank as steep as earth can be', () => {
    const falling = leaves(60, { bedAt: (x) => x }, 3)
    wait(falling, 10)
    const heights = falling.all().map(({ y }) => y)
    wait(falling, 5)
    expect(falling.lying).toBe(60)
    falling.all().forEach(({ y }, n) => expect(y).toBeCloseTo(heights[n]!, 2))
  })

  it('lies on top of the others, and sinks with them when boots take them away', () => {
    let loft = 0.1
    const falling = leaves(30, { bedAt: () => loft }, 2)
    wait(falling, 8)
    for (const { y } of falling.all()) expect(y).toBeCloseTo(0.1, 1)
    loft = 0
    wait(falling, 2)
    expect(falling.lying).toBe(30)
    for (const { y } of falling.all()) expect(y).toBeLessThan(0.03)
  })

  it('lies on a stone if there is one below it', () => {
    const top = 0.7
    const falling = leaves(30, { solidBelow: (_x, y, _z, reach) => (y >= top && y - reach <= top ? top : null) }, 3)
    wait(falling, 10)
    expect(falling.lying).toBe(30)
    for (const { y } of falling.all()) expect(y).toBeCloseTo(top, 1)
  })

  it('does not hang in the air beside a stone when it swings past the edge', () => {
    const top = 0.7
    const falling = new FallingLeaves(300, { ...LEVEL, solidBelow: (x, y, _z, reach) => (x < 0 && y >= top && y - reach <= top ? top : null) }, createRandom(5))
    for (let n = 0; n < 300; n++) falling.letGo(0, 3, 0)
    wait(falling, 12)
    const high = falling.all().filter(({ y }) => y > 0.1)
    expect(high.length).toBeGreaterThan(30)
    expect(high.length).toBeLessThan(270)
    for (const { x } of high) expect(x).toBeLessThan(0)
  })

  it('is lifted off a stone by water that rises over it', () => {
    let surface: number | null = null
    const falling = leaves(20, { solidBelow: (_x, y, _z, reach) => (y >= 0.2 && y - reach <= 0.2 ? 0.2 : null), surfaceAt: () => surface }, 2)
    wait(falling, 8)
    expect(falling.lying).toBe(20)
    surface = 0.4
    wait(falling, 1)
    expect(falling.afloat).toBe(20)
  })

  it('floats on the water and drifts away with it, until it sinks', () => {
    let landed = 0
    const falling = new FallingLeaves(20, { ...LEVEL, bedAt: () => -0.3, surfaceAt: () => 0, velocityAt: () => ({ x: 0.4, z: 0 }) }, createRandom(5), () => { landed++ })
    for (let n = 0; n < 20; n++) falling.letGo(0, 2, 0)
    wait(falling, 6)
    expect(falling.afloat).toBe(20)
    expect(landed).toBe(20)
    const before = falling.all()
    for (const { y } of before) expect(y).toBeCloseTo(0, 1)
    wait(falling, 5)
    falling.all().forEach(({ x }, n) => expect(x - before[n]!.x).toBeCloseTo(2, 0))
    wait(falling, 90)
    expect(falling.count).toBe(0)
  })

  it('flies up again when a boot sweeps through it, and stays under one that is put down on it', () => {
    const swept = (from: Sole, to: Sole): number => {
      const falling = new FallingLeaves(20, LEVEL, createRandom(5))
      for (let n = 0; n < 20; n++) falling.letGo(0, 0.05, 0)
      wait(falling, 1)
      expect(falling.lying).toBe(20)
      falling.stir(from, to, PICTURE, 0)
      return falling.inAir
    }
    expect(swept({ x: 0, y: 0.01, z: 0.15, yaw: 0 }, { x: 0, y: 0.01, z: 0.08, yaw: 0 })).toBeGreaterThan(5)
    expect(swept({ x: 3, y: 0.01, z: 0.15, yaw: 0 }, { x: 3, y: 0.01, z: 0.08, yaw: 0 })).toBe(0)
    expect(swept({ x: 0, y: 0.001, z: 0, yaw: 0 }, { x: 0, y: 0.001, z: 0, yaw: 0 })).toBe(0)
  })

  it('disappears under new snow, but not under snow that lay there before', () => {
    const winter = { ...STILL, snowCover: 0.6 }
    const falling = leaves(20, {}, 1)
    wait(falling, 5, winter)
    expect(falling.lying).toBe(20)
    wait(falling, 5, { ...STILL, snowCover: 0.95 })
    expect(falling.count).toBe(0)
  })

  it('turns as brown as the others with time', () => {
    const falling = leaves(5, {}, 1)
    const [first] = falling.all()
    wait(falling, 60)
    expect(first!.freshness).toBe(1)
    for (const { freshness } of falling.all()) expect(freshness).toBeLessThan(0.5)
  })

  it('makes room when somebody needs it: the one that lies longest and furthest away goes first', () => {
    const falling = new FallingLeaves(3, LEVEL, createRandom(5))
    falling.letGo(20, 0.1, 0)
    falling.letGo(1, 0.1, 0)
    wait(falling, 2)
    falling.letGo(2, 5, 0)
    expect(falling.makeRoom(0, 0)).toBe(true)
    expect(falling.count).toBe(2)
    expect(Math.max(...falling.all().map(({ x }) => x))).toBeLessThan(5)
    const allInAir = leaves(3)
    expect(allInAir.makeRoom(0, 0)).toBe(false)
  })
})
