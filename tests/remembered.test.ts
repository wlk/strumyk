import { describe, expect, it, vi } from 'vitest'
import { remembered } from '../src/core/remembered'

describe('a function that remembers its last results', () => {
  it('says the same as before, for any number and in any order', () => {
    const f = (x: number): number => Math.sin(x) * 100
    const quick = remembered(f)
    const places = Array.from({ length: 400 }, (_, n) => ((n * 37) % 200) * 0.117 - 11)
    for (const x of [...places, ...places.toReversed(), 0, 1e9, -1e9, 0.1 + 0.2, 0.3]) expect(quick(x)).toBe(f(x))
  })

  it('works out nothing twice in a row, also when it goes to and fro between neighbours', () => {
    const f = vi.fn((x: number) => ({ x }))
    const quick = remembered(f)
    // As the corners of cells are asked for: both sides of each, one after the other.
    for (const x of [1, 1, 1.5, 1, 1.5, 1.5]) expect(quick(x).x).toBe(x)
    expect(f).toHaveBeenCalledTimes(2)
  })

  it.each([0.02, 0.05, 0.125, 0.2, 0.25, 0.5, 1])('keeps a place and what is %d m before and behind it', (step) => {
    const f = vi.fn((x: number) => x)
    const quick = remembered(f)
    let [asked, places] = [0, 0]
    // Many rows, because by chance two neighbours may share a place.
    for (let x = -30; x < 30; x += 0.5) {
      const near = [x, x - step, x + step]
      for (let round = 0; round < 5; round++) for (const each of near) { quick(each); asked++ }
      places += near.length
    }
    expect(f.mock.calls.length).toBeLessThan(places + (asked - places) * 0.25)
  })

  it('knows nothing of a number that is none', () => {
    const quick = remembered((x: number) => (Number.isNaN(x) ? 'none' : 'some'))
    expect([quick(1), quick(Number.NaN), quick(Number.NaN), quick(1)]).toEqual(['some', 'none', 'none', 'some'])
  })
})
