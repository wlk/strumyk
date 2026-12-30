import { describe, expect, it } from 'vitest'
import { DEEPEST, litterDepth, litterOver } from '../src/world/litter'
import { makeLandTile } from '../src/world/land/tiles'
import { zAt } from '../src/world/stream'
import { makeStrip, terrainGrid, type StripPoints } from '../src/world/terrainStrips'
import { TreeIndex } from '../src/world/woods'

const finish = (work: Generator<void, StripPoints>): StripPoints => {
  for (;;) {
    const step = work.next()
    if (step.done) return step.value
  }
}
const nobody = new TreeIndex()
const mean = (values: ArrayLike<number>): number => Array.from(values).reduce((sum, value) => sum + value, 0) / values.length

/** Loose leaves are drawn only around the player. Further away the picture of the ground stands for them, and has to know where they lie. */
describe('the depth of leaves on a piece of ground', () => {
  it('is that of the leaves themselves', () => {
    const depthAt = litterOver(0, 40, [-24, 24])
    let off = 0
    let count = 0
    for (let x = 0.3; x < 40; x += 1.7) for (let d = 1.5; d < 12; d += 0.9) {
      off += Math.abs(depthAt(x, zAt(x, d)) - litterDepth(x, zAt(x, d)))
      count++
    }
    expect(off / count).toBeLessThan(DEEPEST * 0.08)
  })

  it('is the same for neighbours at their border', () => {
    const [left, right] = [litterOver(0, 10, [-24, 24]), litterOver(10, 20, [-24, 24])]
    for (let z = -23; z < 23; z += 0.7) expect(left(10, z)).toBeCloseTo(right(10, z), 5)
  })

  it('goes with every point of the ground, for near and for far pieces alike', () => {
    const [fine, coarse] = [false, true].map((isCoarse) => mean(finish(makeStrip(terrainGrid(0.25), nobody, 40, isCoarse)).litter)) as [number, number]
    expect(fine).toBeGreaterThan(0.05)
    expect(Math.abs(fine - coarse)).toBeLessThan(fine * 0.2)
    const tiles = [0.5, 1, 2, 4].map((mesh) => mean(finish(makeLandTile(nobody, 32, 48, mesh)).litter))
    for (const depth of tiles) expect(Math.abs(depth - tiles[0]!)).toBeLessThan(tiles[0]! * 0.15)
  })
})
