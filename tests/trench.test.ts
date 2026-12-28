import { beforeAll, expect, it } from 'vitest'
import { loadRapier } from '../src/physics/physicsWorld'
import { halfWidth, zAt } from '../src/world/stream'
import { streamScene } from './streamScene'

beforeAll(loadRapier)

it('a trench dug from the bank into the stream fills with water', () => {
  const x = 66
  const { ground, water, run } = streamScene(58, 74)
  const edge = halfWidth(x)
  const far = zAt(x, edge + 1.6)
  const depth = () => water.sim.depthAt(x, far)
  expect(depth()).toBeLessThan(0.005)
  for (let round = 0; round < 4; round++) for (let d = edge - 0.2; d <= edge + 1.8; d += 0.2) ground.dig(x, zAt(x, d))
  expect(ground.changeAt(x, far)).toBeLessThan(-0.25)
  run(45)
  expect(depth()).toBeGreaterThan(0.05)
  // Water stands level with the stream it came from.
  expect(water.sim.surfaceAt(x, far)!).toBeCloseTo(water.sim.surfaceAt(x, zAt(x, 0))!, 1)
  const total = water.sim.volume()
  run(5)
  expect(water.sim.volume()).toBeLessThan(total * 1.5)
})
