import { describe, expect, it } from 'vitest'
import { isOnCliff } from '../src/world/canyon'
import { limitToRange } from '../src/world/land/range'
import { bedHeight, FALLS, gorgeWeight, halfWidth, pondWeight, SOURCE_X, streamDistance, WORLD, zAt } from '../src/world/stream'
import { terrainHeight, unshapedHeight } from '../src/world/terrain'

const every = (from: number, to: number, step = 0.1) => Array.from({ length: Math.round((to - from) / step) }, (_, i) => from + i * step)

describe('stretches of the stream', () => {
  it('lets the player walk from the source to the lake, more than a kilometre', () => {
    expect(WORLD.playMaxX - WORLD.playMinX).toBeGreaterThan(1100)
    expect(limitToRange(WORLD.playMinX - 5, 0).limited).toBe(true)
    expect(limitToRange(60, zAt(60, 11)).limited).toBe(false)
  })

  it('leaves both photographed locations untouched by the new parts', () => {
    for (const x of every(2, 93, 1)) {
      expect(gorgeWeight(x)).toBe(0)
      expect(pondWeight(x)).toBe(0)
    }
  })

  it('has a gorge with small waterfalls upstream', () => {
    const drops = every(-60, 0).filter((x) => bedHeight(x) - bedHeight(x + 0.4) > 0.15)
    const falls = drops.filter((x, i) => i === 0 || x - drops[i - 1]! > 1)
    expect(falls.length).toBeGreaterThanOrEqual(5)
    expect(halfWidth(-30)).toBeLessThan(halfWidth(20))
  })

  it('has room between the falls near the spring: not one step after the other', () => {
    const near = FALLS.filter(({ x }) => x < -250).toSorted((a, b) => a.x - b.x)
    expect(near.filter(({ x }) => x < SOURCE_X + 40)).toHaveLength(2)
    expect(near).toHaveLength(7)
    for (const [n, { x }] of near.entries()) if (n > 0) expect(x - near[n - 1]!.x, `${x}`).toBeGreaterThan(8)
    // The high one is still the highest of all.
    expect(Math.max(...near.map(({ drop }) => drop))).toBe(Math.max(...FALLS.map(({ drop }) => drop)))
  })

  it('strews loose things as it did when there were more falls, so that the rest of the forest stays as it is', () => {
    const stepAt = (height: (x: number, z: number) => number, x: number): number => height(x - 0.6, zAt(x - 0.6, 0)) - height(x + 0.6, zAt(x + 0.6, 0))
    expect(stepAt(unshapedHeight, -309)).toBeGreaterThan(stepAt(terrainHeight, -309) + 0.35)
    expect(stepAt(unshapedHeight, -298)).toBeCloseTo(stepAt(terrainHeight, -298), 6)
  })

  it('has a wide pond downstream that is deeper than its outlet', () => {
    expect(halfWidth(132)).toBeGreaterThan(3)
    expect(bedHeight(132)).toBeLessThan(bedHeight(158) - 0.2)
  })

  it('has no cracks or spikes anywhere on the walk, except where the walls of the canyon are', () => {
    for (const d of [-6, -2, 0, 2, 6]) for (const x of every(WORLD.playMinX, WORLD.playMaxX, 0.25)) {
      if (isOnCliff(x, zAt(x, d), 0.1)) continue
      const z = zAt(x, d)
      expect(Math.abs(terrainHeight(x, z) - terrainHeight(x + 0.02, z))).toBeLessThan(0.15)
    }
    expect(streamDistance(140, zAt(140, 5))).toBeCloseTo(5, 5)
  })
})
