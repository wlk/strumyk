import { describe, expect, it } from 'vitest'
import { gridStops, levelAt, LEVELS, stripIndex, type Strip } from '../src/world/gridLevels'

/** 3 columns of the outer part, 17 evenly spaced ones, 3 of the outer part. */
const COLUMNS = 23
const EVEN = [3, 19] as const
const ROWS = 9
const strip = (level: number, before = level, after = level): Strip => ({ rows: ROWS, columns: COLUMNS, even: EVEN, level, before, after })

const area = (index: Uint32Array): number => {
  let sum = 0
  for (let i = 0; i < index.length; i += 3) {
    const [a, b, c] = [index[i]!, index[i + 1]!, index[i + 2]!].map((v) => [Math.floor(v / COLUMNS), v % COLUMNS] as const)
    const twice = (b![0] - a![0]) * (c![1] - a![1]) - (c![0] - a![0]) * (b![1] - a![1])
    expect(twice).toBeLessThanOrEqual(0) // all faces look the same way
    sum -= twice / 2
  }
  return sum
}
/** Columns used on one border row by triangles that have an edge there. */
const border = (index: Uint32Array, row: number): number[] => {
  const used = new Set<number>()
  for (let i = 0; i < index.length; i += 3) {
    const on = [...new Set([...index.slice(i, i + 3)])].filter((v) => Math.floor(v / COLUMNS) === row)
    if (on.length === 2) on.forEach((v) => used.add(v % COLUMNS))
  }
  return [...used].sort((a, b) => a - b)
}

describe('levels of detail of the ground', () => {
  it('keep all columns of the uneven outer part and thin out the even middle', () => {
    expect(gridStops(COLUMNS, EVEN, 0)).toHaveLength(COLUMNS)
    expect(gridStops(COLUMNS, EVEN, 2)).toEqual([0, 1, 2, 3, 7, 11, 15, 19, 20, 21, 22])
    expect(gridStops(12, [1, 10], 1)).toEqual([0, 1, 3, 5, 7, 9, 10, 11])
  })

  it('cover the same area without holes or overlaps on every level', () => {
    for (let level = 0; level < LEVELS.length + 1; level++) for (let before = level; before < 3; before++) for (let after = level; after < 3; after++) {
      expect(area(stripIndex(strip(level, before, after)))).toBeCloseTo((ROWS - 1) * (COLUMNS - 1), 6)
    }
  })

  it('leave no cracks: neighbours use the same points on their common border', () => {
    const fine = stripIndex(strip(0, 2, 1))
    expect(border(fine, 0)).toEqual(border(stripIndex(strip(2)), ROWS - 1))
    expect(border(fine, ROWS - 1)).toEqual(border(stripIndex(strip(1)), 0))
  })

  it('save triangles with the distance', () => {
    const [near, middle, far] = [0, 1, 2].map((level) => stripIndex({ rows: 101, columns: 361, even: [40, 320], level, before: level, after: level }).length / 3)
    expect(middle!).toBeLessThan(near! * 0.4)
    expect(far!).toBeLessThan(near! * 0.15)
    expect(levelAt(0)).toBe(0)
    expect(levelAt(LEVELS[0])).toBe(1)
    expect(levelAt(500)).toBe(LEVELS.length)
  })
})
