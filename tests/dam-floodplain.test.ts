import { beforeAll, expect, it } from 'vitest'
import { loadRapier } from '../src/physics/physicsWorld'
import { bankHeight, centerZ, halfWidth, zAt } from '../src/world/stream'
import { terrainHeight } from '../src/world/terrain'
import { INFLOW, pileRocks, streamScene } from './streamScene'

beforeAll(loadRapier)

it('rocks across the floodplain raise the water, it overflows, and it drains when they are gone', () => {
  const x = 70
  const { world, water, run } = streamScene(54, 75)
  const upstream = x - 0.7
  const z = centerZ(upstream)
  const before = water.sim.depthAt(upstream, z)
  const rocks = pileRocks(world, x)
  run(70)
  expect(water.sim.outflowRate()).toBeLessThan(INFLOW * 0.6)
  // The flat pool takes many minutes to fill, so let rain swell the stream.
  run(130, INFLOW * 3)
  const dammed = water.sim.depthAt(upstream, z)
  expect(dammed).toBeGreaterThan(before + 0.09)
  expect(dammed).toBeLessThan(bankHeight(x) + 0.3)
  expect(water.lodgedCount).toBeGreaterThan(8)
  // The pool left the channel and spreads over the plain, and water passes the dam again.
  expect(water.sim.depthAt(upstream, zAt(upstream, halfWidth(upstream) + 1))).toBeGreaterThan(0.01)
  expect(water.sim.outflowRate()).toBeGreaterThan(INFLOW)
  const aside = { x: x + 1, z: zAt(x + 1, 6) }
  for (const id of rocks) world.items.get(id)!.body.setTranslation({ ...aside, y: terrainHeight(aside.x, aside.z) + 0.3 }, true)
  run(20)
  expect(water.sim.depthAt(upstream, z)).toBeLessThan(dammed - 0.05)
})
