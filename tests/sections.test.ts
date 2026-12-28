import { describe, expect, it } from 'vitest'
import { limitToRange } from '../src/world/land/range'
import { bedHeight, gorgeWeight, halfWidth, pondWeight, streamDistance, WORLD, zAt } from '../src/world/stream'
import { terrainHeight } from '../src/world/terrain'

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

  it('has a wide pond downstream that is deeper than its outlet', () => {
    expect(halfWidth(132)).toBeGreaterThan(3)
    expect(bedHeight(132)).toBeLessThan(bedHeight(158) - 0.2)
  })

  it('has no cracks or spikes anywhere on the walk', () => {
    for (const d of [-6, -2, 0, 2, 6]) for (const x of every(WORLD.playMinX, WORLD.playMaxX, 0.25)) {
      const z = zAt(x, d)
      expect(Math.abs(terrainHeight(x, z) - terrainHeight(x + 0.02, z))).toBeLessThan(0.15)
    }
    expect(streamDistance(140, zAt(140, 5))).toBeCloseTo(5, 5)
  })
})
