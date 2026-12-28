import { describe, expect, it } from 'vitest'
import { bankHeight, centerZ, halfWidth, islandHeight, ISLANDS, SOURCE_X, WORLD, zAt } from '../src/world/stream'
import { limitToRange, rangeAt } from '../src/world/land/range'
import { PATH } from '../src/world/spots/path'
import { TOWER } from '../src/world/site'
import { terrainHeight, terrainMasks, type TerrainMasks } from '../src/world/terrain'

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

  describe('has different kinds of ground', () => {
    /** The mean over a stretch, at a distance from the edge of the water. */
    const mean = (key: keyof TerrainMasks, from: number, to: number, fromWater: number): number => {
      const xs = Array.from({ length: 60 }, (_, n) => from + ((to - from) * n) / 60)
      return xs.reduce((sum, x) => sum + terrainMasks(x, zAt(x, halfWidth(x) + fromWater))[key], 0) / xs.length
    }

    it('silt and rotting leaves where the water is slow, clean sand where it runs', () => {
      expect(mean('mud', 60, 100, -0.8)).toBeGreaterThan(0.45)
      expect(mean('mud', 5, 40, -0.6)).toBeLessThan(0.25)
    })

    it('mud here and there along the edge of slow water, and none in the forest', () => {
      expect(mean('mud', 60, 100, 0.25)).toBeGreaterThan(0.25)
      expect(mean('mud', 60, 100, 6)).toBeLessThan(0.05)
      // It is no strip of one width.
      const wide = Array.from({ length: 120 }, (_, n) => 440 + n).filter((x) => terrainMasks(x, zAt(x, halfWidth(x) + 0.5)).mud > 0.35).length / 120
      expect(wide).toBeGreaterThan(0.15)
      expect(wide).toBeLessThan(0.7)
      expect(mean('soil', 60, 100, 0.35)).toBeGreaterThan(0.3)
    })

    it('no mud where there is no water: in the gully above the source and on top of an island', () => {
      const gully = Array.from({ length: 20 }, (_, n) => SOURCE_X - 2 - n * 0.5)
      for (const x of gully) for (const aside of [-0.8, 0, 0.8]) expect(terrainMasks(x, zAt(x, aside)).mud).toBe(0)
      const dry = ISLANDS.filter(({ x, distance }) => islandHeight(x, distance) > 0.3)
      expect(dry.length).toBeGreaterThan(0)
      for (const { x, distance } of dry) expect(terrainMasks(x, zAt(x, distance)).mud).toBe(0)
    })

    it('trodden leaves on the paths, but not on the floor of the tower', () => {
      const [x, z] = [PATH[40]!.x, PATH[40]!.z]
      expect(terrainMasks(x, z).trodden).toBeGreaterThan(0.6)
      expect(terrainMasks(x, z + 3).trodden).toBeLessThan(0.1)
      expect(terrainMasks(TOWER.x, TOWER.z)).toMatchObject({ trodden: 0 })
      expect(terrainMasks(TOWER.x, TOWER.z).soil).toBeGreaterThan(0.5)
    })

    it('grass in the meadow and nowhere else', () => {
      expect(mean('turf', 195, 250, 4)).toBeGreaterThan(0.5)
      expect(mean('turf', 5, 110, 4)).toBe(0)
      expect(mean('turf', -420, -350, 4)).toBe(0)
    })

    it('whose shares are all between none and all', () => {
      for (let x = -470; x < 660; x += 7.3) for (let z = -20; z < 20; z += 1.7) {
        for (const value of Object.values(terrainMasks(x, z))) {
          expect(value).toBeGreaterThanOrEqual(0)
          expect(value).toBeLessThanOrEqual(1)
        }
      }
    })
  })

  it('holds the player in the forest, also at its corners', () => {
    for (const [x, z] of [[-900, 0], [900, 0], [40, 120], [40, -99], [999, 999], [-999, -999]] as const) {
      const p = limitToRange(x, z)
      expect(p.x).toBeGreaterThanOrEqual(WORLD.playMinX)
      expect(p.x).toBeLessThanOrEqual(WORLD.playMaxX)
      expect(Math.abs(p.z)).toBeLessThanOrEqual(rangeAt(p.x, Math.sign(p.z)) + 1e-6)
      expect(p.limited).toBe(true)
    }
    expect(limitToRange(40, centerZ(40) + 2)).toMatchObject({ x: 40, limited: false })
  })
})
