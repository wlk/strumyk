import { describe, expect, it } from 'vitest'
import { bankHeight, centerZ, halfWidth, limitToCorridor, streamDistance, WORLD } from '../src/world/stream'
import { terrainHeight, terrainMasks } from '../src/world/terrain'

describe('stream and terrain', () => {
  it('is finite and repeatable everywhere', () => {
    for (let x = -60; x <= 150; x += 3.7) for (let z = -60; z <= 60; z += 3.3) {
      const y = terrainHeight(x, z)
      expect(Number.isFinite(y)).toBe(true)
      expect(terrainHeight(x, z)).toBe(y)
    }
  })

  it('runs downhill, and at the photographed locations no sill holds a deep natural pool', () => {
    let highestDownstream = -Infinity
    let worst = 0
    for (let x = 100; x >= 0; x -= 0.1) {
      const y = terrainHeight(x, centerZ(x))
      highestDownstream = Math.max(highestDownstream, y)
      worst = Math.max(worst, highestDownstream - y)
    }
    expect(terrainHeight(WORLD.minX, centerZ(WORLD.minX))).toBeGreaterThan(terrainHeight(WORLD.maxX, centerZ(WORLD.maxX)) + 1)
    expect(worst).toBeLessThan(0.09)
  })

  it('keeps the channel inside the water grid with room to flood', () => {
    for (let x = WORLD.minX; x <= WORLD.maxX; x += 0.5) {
      expect(Math.abs(centerZ(x)) + halfWidth(x) + 2).toBeLessThan(WORLD.halfZ)
    }
  })

  it('has high eroded banks at location 1 and a shallow channel at location 2', () => {
    expect(bankHeight(16)).toBeGreaterThan(0.7)
    expect(bankHeight(75)).toBeLessThan(0.35)
    const wall = Math.max(...[-1.4, -1.2, -1.0, -0.8].map((d) => terrainHeight(16, centerZ(16) + d))) - terrainHeight(16, centerZ(16))
    expect(wall).toBeGreaterThan(0.6)
  })

  it('paints sand in the bed and litter on the forest floor', () => {
    expect(terrainMasks(20, centerZ(20)).sand).toBeGreaterThan(0.7)
    expect(terrainMasks(20, centerZ(20) - 5).sand).toBeLessThan(0.1)
  })

  it('holds the player in the corridor, also at its corners', () => {
    for (const [x, z] of [[-900, 0], [900, 0], [40, 99], [40, -99], [999, 999], [-999, -999]] as const) {
      const p = limitToCorridor(x, z)
      expect(p.x).toBeGreaterThanOrEqual(WORLD.playMinX)
      expect(p.x).toBeLessThanOrEqual(WORLD.playMaxX)
      expect(Math.abs(streamDistance(p.x, p.z))).toBeLessThanOrEqual(WORLD.corridor + 1e-6)
      expect(p.limited).toBe(true)
    }
    expect(limitToCorridor(40, centerZ(40) + 2)).toMatchObject({ x: 40, limited: false })
  })
})
