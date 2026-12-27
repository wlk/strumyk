import { describe, expect, it } from 'vitest'
import { eachInRuns, parseRuns, toRuns } from '../src/core/runs'

describe('runs of numbers in a long row of zeros', () => {
  const row = [0, 0, 5, -3, 0, 0, 0, 7, 0]

  it('keep only what is not zero, and give it back', () => {
    const runs = toRuns([[0, row.length]], (i) => row[i]!)
    expect(runs).toEqual([[2, 5, -3], [7, 7]])
    const back = row.map(() => 0)
    eachInRuns(runs, (i, value) => { back[i] = value })
    expect(back).toEqual(row)
  })

  it('look only at the given parts', () => {
    expect(toRuns([[0, 3], [3, 4]], (i) => row[i]!)).toEqual([[2, 5], [3, -3]])
    expect(toRuns([], () => 1)).toEqual([])
  })

  it('are refused when they do not fit the row', () => {
    const limits = { count: 9, least: -10, most: 10 }
    expect(parseRuns([[2, 5, -3], [7, 7]], limits)).toEqual([[2, 5, -3], [7, 7]])
    for (const bad of [null, {}, [3], [[]], [[1]], [[-1, 2]], [[8, 1, 1]], [[1, 11]], [[1, 0.5]], [[1, null]], [['1', 2]]]) {
      expect(parseRuns(bad, limits), JSON.stringify(bad)).toBeNull()
    }
  })
})
