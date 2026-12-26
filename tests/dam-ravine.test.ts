import { beforeAll, expect, it } from 'vitest'
import { loadRapier } from '../src/physics/physicsWorld'
import { bankHeight, centerZ, zAt } from '../src/world/stream'
import { terrainHeight } from '../src/world/terrain'
import { INFLOW, pileRocks, streamScene } from './streamScene'

beforeAll(loadRapier)

it('rocks across the ravine raise the water, it overflows, and it drains when they are gone', () => {
  const x = 24
  const { world, water, run } = streamScene(14, 28)
  const upstream = x - 0.7
  const z = centerZ(upstream)
  const before = water.sim.depthAt(upstream, z)
  const rocks = pileRocks(world, x)
  run(150)
  const dammed = water.sim.depthAt(upstream, z)
  expect(dammed).toBeGreaterThan(before + 0.09)
  expect(dammed).toBeLessThan(bankHeight(x) + 0.3)
  expect(water.lodgedCount).toBeGreaterThan(8)
  // Full pool: as much runs over and around the dam as flows in.
  expect(water.sim.outflowRate()).toBeGreaterThan(INFLOW * 0.7)
  const aside = { x: x + 1, z: zAt(x + 1, 6) }
  for (const id of rocks) world.items.get(id)!.body.setTranslation({ ...aside, y: terrainHeight(aside.x, aside.z) + 0.3 }, true)
  run(20)
  expect(water.sim.depthAt(upstream, z)).toBeLessThan(dammed - 0.05)
})
