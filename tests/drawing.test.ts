import { describe, expect, it } from 'vitest'
import { countBelow } from '../src/core/math'
import { isInSight } from '../src/render/sight'

describe('what is drawn', () => {
  it('countBelow finds how many plants are up', () => {
    const ranks = [0.1, 0.2, 0.2, 0.5, 0.8]
    expect(countBelow(ranks, 0)).toBe(0)
    expect(countBelow(ranks, 0.2)).toBe(1)
    expect(countBelow(ranks, 0.21)).toBe(3)
    expect(countBelow(ranks, 2)).toBe(5)
    expect(countBelow([], 1)).toBe(0)
  })

  it('things ahead are in sight, things behind only close by', () => {
    const sight = { x: 10, z: 5, yaw: -Math.PI / 2 } // looking along +x
    expect(isInSight(sight, 60, 5, 12)).toBe(true)
    expect(isInSight(sight, 60, 5 + 80, 12)).toBe(true) // 58 degrees to the side: corner of a wide screen
    expect(isInSight(sight, 10, 65, 12)).toBe(false)
    expect(isInSight(sight, -40, 5, 12)).toBe(false)
    expect(isInSight(sight, 0, 5, 12)).toBe(true)
  })
})
