import { describe, expect, it } from 'vitest'
import { refilled } from '../src/core/allowance'

const RULE = { perSecond: 4, most: 8 } as const

describe('something that is used up and comes back with time', () => {
  it('comes back at its pace', () => {
    expect(refilled(1, 0.5, RULE)).toBe(3)
    expect(refilled(-2, 1, RULE)).toBe(2)
  })

  it('is never more than can be saved up', () => {
    expect(refilled(7, 60, RULE)).toBe(8)
    expect(refilled(8, 0, RULE)).toBe(8)
  })

  it('does not shrink when the clock goes back', () => {
    expect(refilled(3, -5, RULE)).toBe(3)
  })
})
