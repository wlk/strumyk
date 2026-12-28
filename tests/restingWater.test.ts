import { beforeEach, describe, expect, it } from 'vitest'
import { WaterSim } from '../src/sim/waterSim'

const [NX, NZ, CELL] = [160, 60, 0.1]
/** Rows that belong to the stream, along one side of the grid. */
const STREAM = 46
const DT = 1 / 60

/** A bowl in level ground beside a stream: deepest in the middle, `depth` metres below the ground. */
const bowl = (i0: number, k0: number, radius: number, depth: number) => (i: number, k: number): number => -depth * Math.max(0, 1 - ((i - i0) ** 2 + (k - k0) ** 2) / radius ** 2)

let water: WaterSim
let shapes: readonly ((i: number, k: number) => number)[]
const cellsBelow = (level: number, i0 = 0, i1 = NX): Int32Array => {
  const cells: number[] = []
  for (let i = i0; i < i1; i++) for (let k = 0; k < STREAM - 2; k++) if (water.bed[i * NZ + k]! < level) cells.push(i * NZ + k)
  return Int32Array.from(cells)
}
const volumeOf = (cells: Int32Array): number => cells.reduce((sum, c) => sum + water.depth[c]!, 0) * CELL * CELL
const run = (seconds: number): void => { for (let t = 0; t < seconds; t += DT) water.step(DT, 0.01) }
/** How many cells the solver looks at, those of the stream itself not counted. */
const looked = (): number => water.lo.reduce((sum, lo, i) => sum + Math.max(0, Math.min(water.hi[i]!, STREAM - 3) - lo + 1), 0)
const setUp = (...bowls: typeof shapes): void => {
  shapes = bowls
  // The stream falls along x and lies 0.3 m below the ground beside it.
  water = new WaterSim({
    nx: NX, nz: NZ, cell: CELL, minX: 0, minZ: 0,
    bed: (x, z) => {
      const [i, k] = [Math.floor(x / CELL), Math.floor(z / CELL)]
      return k >= STREAM ? -0.3 - x * 0.004 : 1 - x * 0.004 + Math.min(0, ...shapes.map((shape) => shape(i, k)))
    },
  })
  run(6)
}
/** Fill a hollow up to a level at once. */
const fill = (cells: Int32Array, level: number): void => { for (const c of cells) water.addWater(c, level - water.bed[c]!) }

describe('water that stands in a hollow', () => {
  const LEVEL = 0.9
  let pool: Int32Array
  beforeEach(() => {
    setUp(bowl(60, 20, 9, 0.2))
    pool = cellsBelow(LEVEL)
    fill(pool, LEVEL)
  })

  it('costs nothing once it rests, and is seen as before', () => {
    expect(looked()).toBeGreaterThan(100)
    expect(water.isCalm(pool, 1)).toBe(true)
    water.rest([pool])
    expect(looked()).toBe(0)
    const volume = volumeOf(pool)
    run(20)
    expect(looked()).toBe(0)
    expect(volumeOf(pool)).toBe(volume)
    expect(water.surfaceAt(6.05, 2.05)).toBeCloseTo(LEVEL, 5)
    expect(water.velocityAt(6.05, 2.05)).toEqual({ x: 0, z: 0 })
  })

  it('wakes where something falls into it, swashes to and fro and loses nothing, and can rest again', () => {
    water.rest([pool])
    const volume = volumeOf(pool)
    water.disturb(6.05, 2.05, 0.3, 0.03)
    expect(water.isCalm(pool, 1)).toBe(false)
    let highest = 0
    for (let n = 0; n < 60; n++) {
      water.step(DT, 0.01)
      highest = Math.max(highest, (water.surfaceAt(6.55, 2.05) ?? 0) - LEVEL)
    }
    expect(highest).toBeGreaterThan(0.001)
    run(25)
    expect(water.isCalm(pool, 1)).toBe(true)
    // The thinnest edge seeps away, as everywhere.
    expect(volumeOf(cellsBelow(1))).toBeCloseTo(volume, 3)
    water.rest([cellsBelow(1)])
    run(1)
    expect(looked()).toBe(0)
  })

  it('runs out where somebody digs a way to the stream', () => {
    water.rest([pool])
    const volume = volumeOf(pool)
    for (let k = 20; k < STREAM; k++) for (let i = 58; i < 62; i++) water.bed[i * NZ + k] = Math.min(water.bed[i * NZ + k]!, 0.8 - (k - 20) * 0.01)
    run(3)
    // Nobody told the water yet.
    expect(volumeOf(pool)).toBe(volume)
    water.wake(pool)
    run(20)
    expect(water.depthAt(6.05, 2.05)).toBeLessThan(0.03)
  })

  it('is no calm water while it runs over its brim', () => {
    const brim = Math.min(...[...cellsBelow(1)].map((c) => water.bed[c]!)) + 0.1
    expect(water.isCalm(pool, brim)).toBe(false)
  })
})

describe('two waters side by side', () => {
  it('rest when both begin at the same time, though each alone would be woken by the other', () => {
    setUp(bowl(60, 20, 9, 0.2), bowl(79, 20, 9, 0.2))
    const [a, b] = [cellsBelow(0.83, 0, 70), cellsBelow(0.83, 70)]
    fill(a, 0.83)
    fill(b, 0.83)
    water.rest([a, b])
    run(1)
    expect(looked()).toBe(0)
  })
})

describe('the level of standing water', () => {
  const RATE = 0.001
  let pool: Int32Array
  beforeEach(() => {
    setUp(bowl(60, 20, 9, 0.2))
    pool = cellsBelow(1).sort((a, b) => water.bed[a]! - water.bed[b]!)
  })
  const surfaces = (): readonly number[] => [...pool].filter((c) => water.depth[c]! > 0).map((c) => water.bed[c]! + water.depth[c]!)

  it('rises from the lowest place, flat all the time, and stops at the goal', () => {
    const lowest = water.bed[pool[0]!]!
    for (let n = 1; n <= 60; n++) {
      water.levelOut(pool, lowest + 0.05, 1, RATE, RATE)
      const [low, high] = [Math.min(...surfaces()), Math.max(...surfaces())]
      expect(high - low).toBeLessThan(1e-5)
      expect(high).toBeCloseTo(lowest + Math.min(0.05, n * RATE), 5)
    }
    expect(water.levelOut(pool, lowest + 0.05, 1, RATE, RATE)).toBe(false)
  })

  it('sinks again until the ground is dry', () => {
    fill(pool, 0.83)
    for (let n = 0; n < 20; n++) expect(water.levelOut(pool, -Infinity, 1, RATE, RATE)).toBe(true)
    expect(Math.max(...surfaces())).toBeCloseTo(0.81, 5)
    while (water.levelOut(pool, -Infinity, 1, RATE, RATE));
    expect(surfaces()).toEqual([])
  })

  it('is left alone where the stream stands higher than the brim', () => {
    fill(pool, 0.9)
    const volume = volumeOf(pool)
    expect(water.levelOut(pool, -Infinity, 0.85, RATE, RATE)).toBe(false)
    expect(volumeOf(pool)).toBe(volume)
  })

  it('counts what comes and goes', () => {
    const before = water.budget()
    water.levelOut(pool, 0.9, 1, Infinity, Infinity)
    const filled = water.budget()
    expect(filled.inflow - before.inflow).toBeCloseTo(volumeOf(pool), 6)
    water.levelOut(pool, -Infinity, 1, Infinity, Infinity)
    expect(water.budget().seeped - filled.seeped).toBeCloseTo(filled.inflow - before.inflow, 6)
  })
})
