import { describe, expect, it } from 'vitest'
import { OLD_SHAPES } from '../src/world/kinds'
import { createLayout } from '../src/world/layout'
import { countOfThings, isSpareStone, shovelIn, SPARE_STONES, spareIn, spareStones, thingOf } from '../src/world/thingNumbers'

const layout = createLayout()

describe('the numbers of things', () => {
  it('belong to the things of the forest, then to the shovel, then to the spare stones, and to nothing else', () => {
    expect(thingOf(layout, 5)).toMatchObject({ id: 5, kind: layout.items[5]!.kind })
    expect(thingOf(layout, shovelIn(layout))).toEqual({ id: layout.items.length, kind: 'shovel', variant: 0, scale: 1 })
    expect(thingOf(layout, spareIn(layout, 0))?.kind).toBe('rock')
    for (const id of [-1, 1.5, NaN, countOfThings(layout)]) {
      expect(thingOf(layout, id), `${id}`).toBeNull()
      expect(isSpareStone(layout, id), `${id}`).toBe(false)
    }
    expect(isSpareStone(layout, shovelIn(layout))).toBe(false)
    expect(isSpareStone(layout, countOfThings(layout) - 1)).toBe(true)
  })

  it('say what a spare stone looks like, everywhere and always the same', () => {
    const [stones, others] = [spareStones(layout), spareStones(createLayout())]
    expect(stones).toEqual(others)
    expect(stones).toHaveLength(SPARE_STONES)
    expect(new Set(stones.map(({ id }) => id)).size).toBe(SPARE_STONES)
    // Angular ones of all shapes, for one hand and for both.
    expect(new Set(stones.map(({ variant }) => variant)).size).toBe(OLD_SHAPES.rock)
    expect(Math.min(...stones.map(({ scale }) => scale))).toBeLessThan(0.62)
    expect(Math.max(...stones.map(({ scale }) => scale))).toBeGreaterThan(0.95)
  })
})
