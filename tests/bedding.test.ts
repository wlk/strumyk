import { describe, expect, it } from 'vitest'
import { FIRMER, firmnessAt } from '../src/world/bedding'
import { MIRES, spotIn } from '../src/world/mires'
import { halfWidth, zAt } from '../src/world/stream'
import { terrainMasks } from '../src/world/terrain'

const DRY = { wetness: 0, isTurned: false, isFlooded: false }
const WET = { ...DRY, wetness: 1 }

/** The first place along the stream where the ground is like that. */
const placeWith = (fits: (x: number, z: number) => boolean): readonly [number, number] => {
  for (let x = 20; x < 110; x += 1.7) for (let d = 1.5; d < 8; d += 0.4) for (const side of [-1, 1]) {
    const z = zAt(x, side * (halfWidth(x) + d))
    if (fits(x, z)) return [x, z]
  }
  throw new Error('no such place')
}

describe('how firmly the ground holds what lies on it', () => {
  it('leaves hold a little, bare earth more, and wet earth most', () => {
    const leaves = placeWith((x, z) => terrainMasks(x, z).soil < 0.01)
    const earth = placeWith((x, z) => terrainMasks(x, z).soil > 0.9)
    expect(firmnessAt(...leaves, WET)).toBeCloseTo(1, 1)
    expect(firmnessAt(...earth, DRY)).toBeCloseTo(FIRMER.earth, 1)
    expect(firmnessAt(...earth, WET)).toBeGreaterThan(FIRMER.mud - 0.2)
    expect(firmnessAt(...earth, { ...DRY, wetness: 0.5 })).toBeGreaterThan(FIRMER.earth)
  })

  it('deep mud holds in every weather', () => {
    const mire = MIRES.find(({ x }) => x === 82.5)!
    expect(firmnessAt(...spotIn(mire, mire.x, mire.reach * 0.3), DRY)).toBeGreaterThan(FIRMER.mud - 0.3)
  })

  it('soil that somebody dug or heaped up is bare earth', () => {
    const leaves = placeWith((x, z) => terrainMasks(x, z).soil < 0.01)
    expect(firmnessAt(...leaves, { ...DRY, isTurned: true })).toBeCloseTo(FIRMER.earth, 5)
    expect(firmnessAt(...leaves, { ...WET, isTurned: true })).toBeCloseTo(FIRMER.mud, 5)
  })

  it('under water gravel holds as little as leaves, and the bottom of a pond like mud', () => {
    expect(firmnessAt(60, zAt(60, 0), { ...WET, isFlooded: true })).toBeLessThan(1.2)
    expect(firmnessAt(132, zAt(132, 0), { ...WET, isFlooded: true })).toBeGreaterThan(FIRMER.mud - 0.3)
  })
})
