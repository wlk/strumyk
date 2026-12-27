import { beforeAll, expect, it } from 'vitest'
import { loadRapier } from '../src/physics/physicsWorld'
import { centerZ, halfWidth, zAt } from '../src/world/stream'
import { TestRelay, together, walker } from './roomRelay'

beforeAll(loadRapier)

it('a dam that one player heaps up holds the water back for the other too', () => {
  const relay = new TestRelay()
  const [a, b] = [walker(), walker()]
  a.enter(relay, { build: 'test', key: null, create: true })
  relay.deliver()
  b.enter(relay)
  relay.deliver()
  const x = Math.round(a.sim.player.feet.x) + 3
  const upstream = x - 0.8
  const depth = (who: typeof a): number => who.sim.water.sim.depthAt(upstream, centerZ(upstream))
  together(relay, [a, b], 2)
  const before = [depth(a), depth(b)]
  // Soil across the stream, more than once: it slides, and the stream takes some of it along.
  const width = halfWidth(x) + 0.5
  for (let round = 0; round < 5; round++) for (let d = -width; d <= width; d += 0.2) a.sim.ground.heap(x, zAt(x, d), 0.02)
  together(relay, [a, b], 0.5)
  expect(b.sim.ground.changeAt(x, centerZ(x))).toBeGreaterThan(0.2)
  expect(b.sim.ground.changeAt(x, centerZ(x))).toBeCloseTo(a.sim.ground.changeAt(x, centerZ(x)), 4)
  together(relay, [a, b], 20)
  const after = [depth(a), depth(b)]
  expect(after[0]!).toBeGreaterThan(before[0]! + 0.05)
  expect(after[1]!).toBeGreaterThan(before[1]! + 0.05)
  // Each computes the water themselves: the same bed gives the same pool, within a few centimetres.
  expect(Math.abs(after[0]! - after[1]!)).toBeLessThan(0.04)
  // What the stream washed off the dam is gone for both.
  expect(b.sim.ground.changeAt(x, centerZ(x))).toBeCloseTo(a.sim.ground.changeAt(x, centerZ(x)), 3)
}, 180_000)
