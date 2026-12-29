import { describe, expect, it } from 'vitest'
import { collect, nearAlong } from '../src/core/cells'

describe('things that are looked up by where they lie along the stream', () => {
  const things = [{ x: -7 }, { x: 0.5 }, { x: 3.9 }, { x: 4 }, { x: 12 }, { x: 0.5 }]
  const near = nearAlong(things, 4, ({ x }) => x)

  it('are all found that are closer than the length of a cell', () => {
    for (let x = -20; x < 20; x += 0.7) {
      const found = near(x)
      for (const thing of things) if (Math.abs(thing.x - x) < 4) expect(found).toContain(thing)
    }
  })

  it('come once each, and nothing from far away', () => {
    expect(near(2)).toEqual([{ x: 0.5 }, { x: 3.9 }, { x: 4 }, { x: 0.5 }])
    expect(near(100)).toEqual([])
  })
})

describe('the list of a cell', () => {
  it('begins with the first thing', () => {
    const cells = new Map<number, string[]>()
    collect(cells, 2, 'a')
    collect(cells, 2, 'b')
    collect(cells, 3, 'c')
    expect([...cells]).toEqual([[2, ['a', 'b']], [3, ['c']]])
  })
})
