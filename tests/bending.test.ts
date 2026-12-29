import { describe, expect, it } from 'vitest'
import { bendTwigs, bendUniforms } from '../src/render/bending'
import { BENDS, MOST_BENDS, type Bend } from '../src/sim/bentTwigs'

const bendAt = (x: number, z: number): Bend => ({ x, z, low: 1, high: 2.5, alongX: 0.3, alongZ: -0.2, parts: 1 })
const around = (): readonly number[] => bendUniforms.uBentAround.value.toArray()

describe('what the shaders hear of bent twigs', () => {
  it('is a circle around all of them, so that twigs elsewhere cost nothing', () => {
    const bends = [bendAt(3, 4), bendAt(9, -2), bendAt(5, 1)]
    bendTwigs(bends)
    const [x, z, square, count] = around()
    expect(count).toBe(3)
    for (const bend of bends) expect(Math.hypot(bend.x - x!, bend.z - z!) + BENDS.reach).toBeLessThanOrEqual(Math.sqrt(square!) + 1e-9)
    // And not much wider than it has to be.
    expect(Math.sqrt(square!)).toBeLessThan(BENDS.reach + 9)
    expect(bendUniforms.uBentAt.value[1]!.toArray()).toEqual([9, -2, 1, 2.5])
    expect(bendUniforms.uBentBy.value[1]!.toArray()).toEqual([0.3, -0.2, 1, 0])
  })

  it('is nothing where nobody is, and no more than there is room for', () => {
    bendTwigs(Array.from({ length: MOST_BENDS + 3 }, (_, n) => bendAt(n, 0)))
    expect(around()[3]).toBe(MOST_BENDS)
    bendTwigs([])
    expect(around()).toEqual([0, 0, 0, 0])
  })
})
