import { describe, expect, it } from 'vitest'
import { constants } from '../src/core/constants'

describe('numbers that are read millions of times', () => {
  it('are the ones that were written down, under the same names and in the same order', () => {
    const swells = constants({ wide: 52, high: 6.5, reach: [12.5, 10] })
    expect(swells.wide + swells.high + swells.reach[1]).toBe(68.5)
    expect(Object.entries(swells)).toEqual([['wide', 52], ['high', 6.5], ['reach', [12.5, 10]]])
    expect({ ...swells, high: 7 }).toEqual({ wide: 52, high: 7, reach: [12.5, 10] })
  })

  it('have nothing to do with other objects that are written alike', () => {
    const [one, other] = [constants({ wide: 52 }), constants({ wide: 0.5 })]
    expect(Object.getPrototypeOf(one)).not.toBe(Object.getPrototypeOf(other))
    expect([one.wide, other.wide]).toEqual([52, 0.5])
  })
})
