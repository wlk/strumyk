import { describe, expect, it } from 'vitest'
import { QUALITY } from '../src/render/quality'
import { LitterMap, layersOf } from '../src/render/litterMap'
import { shared } from '../src/render/shaderKit'

/** Share of the ground that loose leaves hide where they are deepest: the same formula is in the shader. */
const hidden = (layers: number): number => 1 - Math.exp(-layers)

/** Far away the ground takes on the colour of the leaves that are drawn close by. With another share of it a circle would go along with the player. */
describe('the cover of leaves that the ground shows far away', () => {
  it('hides hardly any ground less than the loose leaves of a strong computer, and leaves gaps on a weak one', () => {
    const [low, medium, high] = [QUALITY.low, QUALITY.medium, QUALITY.high].map(({ litter }) => hidden(layersOf(litter)))
    // Measured in pictures: a weak computer shows about a third of the ground between the leaves, a strong one hardly any.
    expect(high).toBeGreaterThan(0.9)
    expect(medium).toBeLessThan(high!)
    expect(low).toBeLessThan(0.75)
    expect(low).toBeGreaterThan(0.6)
  })

  it('is brighter where the picture has no shade between things', () => {
    const lightOf = (isShaded: boolean): number => {
      new LitterMap(QUALITY.low.litter, isShaded)
      return shared.uLitterCover.value.y
    }
    expect(lightOf(true)).toBe(1)
    expect(lightOf(false)).toBeGreaterThan(1.1)
  })
})
