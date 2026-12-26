import { describe, expect, it } from 'vitest'
import { createRandom } from '../src/core/random'
import { DriftingLeaves } from '../src/sim/drift'
import type { WaterField } from '../src/physics/buoyancy'

const river = (speed: number): WaterField => ({
  surfaceAt: (x, z) => (Math.abs(z) < 1 && x < 40 ? 0.2 : null),
  velocityAt: () => ({ x: speed, z: 0 }),
})
const spawn = (random: () => number) => ({ x: random() * 10, z: random() - 0.5 })

describe('DriftingLeaves', () => {
  it('moves with the water and lies on its surface', () => {
    const leaves = new DriftingLeaves(20, spawn, createRandom(1))
    leaves.update(0.02, river(0.5))
    const before = leaves.poses.map((p) => p.x)
    for (let i = 0; i < 100; i++) leaves.update(0.02, river(0.5))
    leaves.poses.forEach((p, i) => {
      expect(p.x - before[i]!).toBeCloseTo(1, 0)
      expect(p.y).toBeCloseTo(0.2, 2)
    })
  })

  it('stays where the water stands still', () => {
    const leaves = new DriftingLeaves(10, spawn, createRandom(1))
    leaves.update(0.02, river(0))
    const before = leaves.poses.map((p) => p.x)
    for (let i = 0; i < 100; i++) leaves.update(0.02, river(0))
    leaves.poses.forEach((p, i) => expect(Math.abs(p.x - before[i]!)).toBeLessThan(0.05))
  })

  it('starts again upstream after leaving the water', () => {
    const leaves = new DriftingLeaves(10, spawn, createRandom(1))
    for (let i = 0; i < 6000; i++) leaves.update(0.02, river(1))
    for (const p of leaves.poses) expect(p.x).toBeLessThan(41)
  })

  it('stays around the player', () => {
    const wide: WaterField = { surfaceAt: () => 0.2, velocityAt: () => ({ x: 1, z: 0 }) }
    const leaves = new DriftingLeaves(30, (random) => ({ x: 300 + random() * 10, z: 0 }), createRandom(1))
    for (let i = 0; i < 1000; i++) leaves.update(0.02, wide, 305, 12)
    for (const p of leaves.poses) expect(Math.abs(p.x - 305)).toBeLessThan(12.1)
  })
})
