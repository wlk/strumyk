import { readdirSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { Rolling, type AnyRow } from '../src/core/rolling'
import { Eyes } from '../src/render/eyes'
import { Making } from '../src/render/making'
import { PARTS } from '../src/render/parts/parts'
import type { ViewPartType } from '../src/render/parts/studio'

describe('the parts of the picture', () => {
  it('are all in the list, and no one twice', async () => {
    const files = readdirSync(new URL('../src/render/parts/', import.meta.url)).filter((file) => file.endsWith('Part.ts'))
    const modules: readonly Readonly<Record<string, unknown>>[] = await Promise.all(files.map((file) => import(`../src/render/parts/${file.slice(0, -3)}.ts`)))
    const parts = modules.flatMap((module) => Object.values(module)).filter((value) => typeof value === 'function') as unknown as readonly ViewPartType[]
    expect(parts.length).toBeGreaterThan(10)
    expect(parts.filter((part) => !PARTS.includes(part)).map(({ name }) => name)).toEqual([])
    expect(new Set(PARTS).size).toBe(PARTS.length)
  })
})

describe('making the surroundings', () => {
  /** A row that needs `portions` portions of work, each a millisecond of a clock that only moves with them. */
  const row = (clock: { now: number }, portions: number): AnyRow & { left: number } => ({
    left: portions, isComplete: false, pieces: new Map(),
    follow() {},
    work(isTimeUp) { while (this.left > 0) { this.left--; clock.now++; if (isTimeUp()) return } },
  })

  it('does all of it on arrival, and little by little for somebody who walks', () => {
    const clock = { now: 0 }
    const [first, second] = [row(clock, 10), row(clock, 10)]
    const making = new Making([first, second], () => clock.now)
    expect(making.follow(0, 0)).toBe(true)
    expect([first.left, second.left]).toEqual([0, 0])
    ;[first.left, second.left] = [5, 5]
    expect(making.follow(2, 1)).toBe(false)
    // What comes first in the list goes first.
    expect([first.left, second.left]).toEqual([2, 5])
    making.follow(3, 1)
    expect([first.left, second.left]).toEqual([0, 4])
    expect(making.follow(60, 1)).toBe(true)
    expect(second.left).toBe(0)
    // Up the slope is as far as along the stream.
    second.left = 5
    expect(making.follow(60, 70)).toBe(true)
    expect(second.left).toBe(0)
  })
})

describe('the first picture', () => {
  it('begins with one piece of everything around the player, the closest one: the graphics card is asked for all programs then', () => {
    const rowOf = (size: number, from = 0): Rolling<number> => new Rolling({
      from, size, count: 40, reach: 30, keep: 40,
      make: function* (n) { yield; yield; return n },
    })
    const [ground, trees, farAway] = [rowOf(10), rowOf(4), rowOf(10, 500)]
    const making = new Making([ground, trees, farAway])
    making.begin(25, 0)
    expect([ground, trees, farAway].map(({ pieces }) => [...pieces.keys()])).toEqual([[2], [6], []])
    // The rest comes as for everybody who arrives somewhere.
    expect(making.follow(25, 0)).toBe(true)
    expect([ground, trees].map(({ isComplete }) => isComplete)).toEqual([true, true])
  })
})

describe('eyes', () => {
  it('see the first picture as it is, and get used to the dark after that', () => {
    const eyes = new Eyes()
    const outside = eyes.look(1, 1, 0.1)
    const enters = eyes.look(0, 1, 0.1)
    const later = Array.from({ length: 100 }, () => eyes.look(0, 1, 0.1)).at(-1)!
    expect(outside).toBeCloseTo(1, 5)
    expect(enters).toBeGreaterThan(outside)
    expect(later).toBeGreaterThan(enters * 1.5)
  })
})
