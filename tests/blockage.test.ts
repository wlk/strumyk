import { describe, expect, it } from 'vitest'
import { createRandom } from '../src/core/random'
import { Blockage, MAX_SLOTS, type BlockedCell, type Obstacle } from '../src/sim/blockage'

const [NX, NZ] = [40, 30]
const DEPTH = 0.5

const stone = (i: number, k: number, top = 0.3, solidity = 0.9): Obstacle => ({
  solidity: 1, cells: [[i, k, 0, top, solidity], [i + 1, k, 0, top, solidity], [i, k + 1, 0, top * 0.8, solidity]],
})
/** What the water finds in every cell once everything has settled. */
const openings = (blockage: Blockage): readonly number[] => {
  for (let n = 0; n < 200; n++) blockage.relax(0.2)
  return [...blockage.slotOf].map((slot) => (slot < 0 ? DEPTH : blockage.openHeight(slot, DEPTH)))
}
const placed = (...obstacles: readonly Obstacle[]): Blockage => {
  const blockage = new Blockage(NX * NZ, NZ, NX)
  blockage.place(obstacles)
  return blockage
}

describe('things in the way of the water', () => {
  it('block as much after many of them came and went as if they had been put there at once', () => {
    const random = createRandom(7)
    const all = Array.from({ length: 40 }, () => stone(Math.floor(random() * 12), Math.floor(random() * 12), 0.1 + random() * 0.6, random()))
    const blockage = placed()
    let there: readonly Obstacle[] = []
    for (let round = 0; round < 60; round++) {
      there = all.filter(() => random() < 0.5)
      blockage.place(there)
      blockage.relax(0.12)
    }
    expect(openings(blockage)).toEqual(openings(placed(...there)))
  })

  it('leave nothing behind when they are gone', () => {
    const blockage = placed(stone(3, 3), stone(4, 3))
    expect(Math.min(...openings(blockage))).toBeLessThan(0.3)
    expect(blockage.size).toBe(5)
    blockage.place([])
    expect(openings(blockage).every((open) => open === DEPTH)).toBe(true)
    expect(blockage.size).toBe(0)
  })

  it('do not hold back the water above or below them', () => {
    const cell = (bottom: number, top: number): Obstacle => ({ solidity: 1, cells: [[5, 5, bottom, top, 1]] })
    const openAt = (obstacle: Obstacle) => openings(placed(obstacle))[5 * NZ + 5]!
    expect(openAt(cell(0.2, 0.4))).toBeCloseTo(0.3, 5)
    expect(openAt(cell(3, 4))).toBe(DEPTH)
    expect(openAt(cell(-0.4, -0.1))).toBe(DEPTH)
  })

  it('are tighter with a greater solidity', () => {
    const { cells } = stone(8, 8)
    const [loose, tight] = [0.4, 0.95].map((solidity) => openings(placed({ cells, solidity }))[8 * NZ + 8]!)
    expect(tight).toBeLessThan(loose! - 0.1)
  })

  it('outside of the water count for nothing', () => {
    expect(placed(stone(-3, 2), stone(NX + 2, 2), stone(2, NZ + 4)).size).toBe(0)
  })

  it('that find no room are counted, and get it as soon as others leave', () => {
    const cells = (from: number, count: number): readonly BlockedCell[] => Array.from({ length: count }, (_, n) => [Math.floor((from + n) / 200), (from + n) % 200, 0, 0.3, 1] as const)
    const blockage = new Blockage(200 * 200, 200, 200)
    const [crowd, late] = [{ solidity: 1, cells: cells(0, MAX_SLOTS) }, { solidity: 1, cells: cells(MAX_SLOTS, 50) }]
    blockage.place([crowd, late])
    expect(blockage.overflow).toBe(50)
    blockage.place([late])
    for (let n = 0; n < 200; n++) blockage.relax(0.2)
    blockage.place([late])
    expect(blockage.overflow).toBe(0)
    for (let n = 0; n < 200; n++) blockage.relax(0.2)
    expect(blockage.openHeight(blockage.slotOf[MAX_SLOTS]!, 0.3)).toBeCloseTo(0, 5)
  })
})
