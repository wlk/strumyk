import { describe, expect, it } from 'vitest'
import { insectsIn } from '../src/config/fauna'
import { createRandom } from '../src/core/random'
import { Insects, SWARMS, swarmsNear } from '../src/sim/insects'
import { distanceToWalls, TOWER } from '../src/world/site'
import { MOUNTAIN } from '../src/world/land/mountain'
import { halfWidth, streamDistance, zAt } from '../src/world/stream'
import { terrainHeight } from '../src/world/terrain'

const SUMMER = insectsIn({ season: 'summer', weather: 'clear' })
const NONE = insectsIn({ season: 'winter', weather: 'clear' })
const centre = { x: 200, z: zAt(200, -2) }

const flying = (seconds: number, wanted = SUMMER) => {
  const insects = new Insects(SUMMER, terrainHeight, createRandom(3))
  for (let t = 0; t < seconds; t += 1 / 60) insects.update(1 / 60, centre, wanted)
  return insects
}
const there = (insects: Insects) => insects.poses.filter(({ size }) => size > 0)

describe('insects', () => {
  it('as many as the season has fly around the player, above the ground', () => {
    const insects = flying(30)
    const { midge: _, ...single } = SUMMER
    expect(there(insects).length).toBeGreaterThan(Object.values(single).reduce((a, b) => a + b, 0) * 0.8)
    for (const { x, y, z } of there(insects)) {
      expect(Math.hypot(x - centre.x, z - centre.z)).toBeLessThan(15)
      expect(y - terrainHeight(x, z)).toBeGreaterThan(-0.05)
      expect(y - terrainHeight(x, z)).toBeLessThan(3.5)
    }
  })

  it('they stay in the air without jumps and rest now and then', () => {
    const insects = flying(5)
    let rested = 0
    for (let t = 0; t < 40; t += 1 / 60) {
      const before = insects.poses.map(({ x, y, z, size }) => ({ x, y, z, size }))
      insects.update(1 / 60, centre, SUMMER)
      insects.poses.forEach(({ x, y, z, size, rest }, n) => {
        if (rest > 0) rested++
        const b = before[n]!
        if (size > 0.05 && b.size > 0.05) expect(Math.hypot(x - b.x, y - b.y, z - b.z)).toBeLessThan(0.2)
      })
    }
    expect(rested).toBeGreaterThan(100)
  })

  it('demoiselles stay at the water', () => {
    for (const { kind, x, z } of there(flying(40))) if (kind === 'demoiselle') expect(Math.abs(streamDistance(x, z))).toBeLessThan(halfWidth(x) * 1.2 + 2.5)
  })

  it('fly around somebody far away from the stream as well, except for the demoiselles', () => {
    const insects = new Insects(SUMMER, terrainHeight, createRandom(4))
    for (let t = 0; t < 30; t += 1 / 60) insects.update(1 / 60, MOUNTAIN, SUMMER)
    const kinds = there(insects).map(({ kind }) => kind)
    expect(kinds.filter((kind) => kind !== 'demoiselle').length).toBeGreaterThan(3)
    expect(kinds).not.toContain('demoiselle')
    for (const { x, y, z } of there(insects)) {
      expect(Math.hypot(x - MOUNTAIN.x, z - MOUNTAIN.z)).toBeLessThan(15)
      expect(y - terrainHeight(x, z)).toBeGreaterThan(-0.05)
    }
  })

  it('disappear when the season is over', () => {
    const insects = flying(10)
    for (let t = 0; t < 3; t += 1 / 60) insects.update(1 / 60, centre, NONE)
    expect(there(insects)).toHaveLength(0)
  })

  it('midges dance at fixed places close to the water', () => {
    expect(swarmsNear(100, terrainHeight)).toHaveLength(SWARMS)
    expect(swarmsNear(100, terrainHeight)).toEqual(swarmsNear(101, terrainHeight))
    for (const { x, z } of swarmsNear(100, terrainHeight)) {
      expect(Math.abs(x - 100)).toBeLessThan(45)
      expect(Math.abs(streamDistance(x, z))).toBeLessThan(halfWidth(x) + 4)
    }
  })

  it('do not fly through the walls of the tower', () => {
    const beside = { x: TOWER.x, z: zAt(TOWER.x, 7) }
    const insects = new Insects(SUMMER, terrainHeight, createRandom(5))
    let near = 0
    for (let t = 0; t < 240; t += 1 / 60) {
      insects.update(1 / 60, beside, SUMMER)
      for (const { x, z } of there(insects)) {
        expect(distanceToWalls(x, z)).toBeGreaterThan(0)
        if (distanceToWalls(x, z) < 1) near++
      }
    }
    expect(near).toBeGreaterThan(20)
  })
})
