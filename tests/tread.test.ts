import { describe, expect, it } from 'vitest'
import { bareness, benched, trodden, type Tread } from '../src/world/spots/tread'

const TREAD: Tread = { half: 0.4, level: 0.5, slope: 2, ends: 0.05 }

describe('a path that feet have made', () => {
  it('is smoother than the ground it leads over', () => {
    const bumpy = trodden([[0, 0], [1, 0], [2, 0], [3, 0], [4, 0]], (x) => (x === 2 ? 1 : 0), 1)
    expect(bumpy.map(({ y }) => y)).toEqual([0, 1 / 3, 1 / 3, 1 / 3, 0])
    expect(bumpy.map(({ x }) => x)).toEqual([0, 1, 2, 3, 4])
  })

  it('is level in its middle, and turns into the slope beside it', () => {
    expect(benched(TREAD, { distance: 0.3, y: 5, along: 0.5 }, 7)).toBe(5)
    expect(benched(TREAD, { distance: 1.2, y: 5, along: 0.5 }, 7)).toBeCloseTo(5.90015, 4)
    expect(benched(TREAD, { distance: 2, y: 5, along: 0.5 }, 7)).toBe(7)
    expect(benched(TREAD, null, 7)).toBe(7)
  })

  it('comes out of the untouched ground at both ends', () => {
    for (const along of [0, 1]) expect(benched(TREAD, { distance: 0, y: 5, along }, 7)).toBe(7)
  })

  it('is bare where people walk', () => {
    expect(bareness(TREAD, 0.1)).toBe(1)
    expect(bareness(TREAD, 1)).toBe(0)
    expect(bareness(TREAD, Infinity)).toBe(0)
  })
})
