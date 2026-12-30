import { describe, expect, it } from 'vitest'
import { nearestIn, tabled } from '../src/core/tables'

describe('a function that is looked up', () => {
  const asked: number[] = []
  const square = tabled({ from: -1, to: 3, step: 0.5 }, (x) => { asked.push(x); return x * x })

  it('is worked out once for each entry, both ends included', () => {
    expect(asked).toEqual([-1, -0.5, 0, 0.5, 1, 1.5, 2, 2.5, 3])
    square(1)
    expect(asked).toHaveLength(9)
  })

  it('goes evenly from one entry to the next', () => {
    expect(square(1.5)).toBeCloseTo(2.25, 9)
    expect(square(1.75)).toBeCloseTo((2.25 + 4) / 2, 9)
  })

  it('stays beyond its ends as it is there', () => {
    expect(square(-7)).toBe(1)
    expect(square(70)).toBeCloseTo(9, 1)
  })
})

describe('the nearest entry of a list', () => {
  it('is the one asked for, or the end that is closer', () => {
    expect([-3, 0, 1, 2, 9].map((n) => nearestIn(['a', 'b', 'c'], n))).toEqual(['a', 'a', 'b', 'c', 'c'])
  })
})
