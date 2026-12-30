import { beforeAll, describe, expect, it } from 'vitest'
import { distance, levelDistance } from '../src/core/math'
import { loadRapier } from '../src/physics/physicsWorld'
import { fromTop, MOUNTAIN } from '../src/world/land/mountain'
import { placeOf, TestRelay, together, walker, type Walker } from './roomRelay'

beforeAll(loadRapier)

describe('two players on the mountain, far away from the stream', () => {
  let relay: TestRelay
  let a: Walker
  let b: Walker
  let rock: number

  beforeAll(() => {
    relay = new TestRelay()
    a = walker({}, 3)
    b = walker({}, 5)
    a.sim.teleport(MOUNTAIN.x, MOUNTAIN.z)
    for (let n = 0; n < 60; n++) a.step()
    // Alone, the first one has sent a rock down the slope.
    const lying = [...a.sim.physics.items.values()].find(({ kind, body }) => kind === 'rock' && fromTop(body.translation().x, body.translation().z) < 6)!
    rock = lying.id
    lying.body.setTranslation({ x: MOUNTAIN.x - 6, y: placeOf(a.sim, rock).y + 0.3, z: MOUNTAIN.z - 9 }, true)
    for (let n = 0; n < 240; n++) a.step()
  }, 120_000)

  it('whoever comes later stands beside the first one, in the same forest', () => {
    expect(a.enter(relay, { build: 'test', key: null, create: true })).toBe(true)
    relay.deliver()
    expect(b.enter(relay)).toBe(true)
    relay.deliver()
    expect(b.said).toEqual(['arrived'])
    const [first, second] = [a.sim.player.feet, b.sim.player.feet]
    expect(distance(first, second)).toBeLessThan(3)
    const [here, there] = [placeOf(a.sim, rock), placeOf(b.sim, rock)]
    expect(distance(here, there)).toBeLessThan(0.05)
  })

  it('both see each other, and where a rock goes that one of them pushes down', () => {
    together(relay, [a, b], 1)
    const seen = b.sim.companions.get(0)!
    expect(levelDistance(seen.now.feet, a.sim.player.feet)).toBeLessThan(0.5)
    const lying = [...a.sim.physics.items.values()].find(({ id, kind, body }) => id !== rock && kind === 'rock' && fromTop(body.translation().x, body.translation().z) < 6)!
    a.sim.gear.hands.take(lying.id, lying.body.translation())
    together(relay, [a, b], 2)
    a.sim.gear.putDown()
    together(relay, [a, b], 4)
    const [here, there] = [placeOf(a.sim, lying.id), placeOf(b.sim, lying.id)]
    expect(distance(here, there)).toBeLessThan(0.1)
  })
})
