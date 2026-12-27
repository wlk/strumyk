import { beforeAll, describe, expect, it } from 'vitest'
import { loadRapier } from '../src/physics/physicsWorld'
import { zAt } from '../src/world/stream'
import { TestRelay, together, walker, type Walker } from './roomRelay'

beforeAll(loadRapier)

describe('two walkers at a frozen stream', () => {
  let relay: TestRelay
  let a: Walker
  let b: Walker
  const pass = (seconds: number): void => together(relay, [a, b], seconds)

  beforeAll(() => {
    relay = new TestRelay()
    a = walker({ season: 'winter', weather: 'snow' }, 3)
    b = walker({ season: 'winter', weather: 'snow' }, 5)
    a.enter(relay, { build: 'test', key: null, create: true })
    relay.deliver()
    b.enter(relay)
    relay.deliver()
    pass(0.5)
  }, 120_000)

  it('a rock that one throws through the ice breaks it before the water comes out, for the other too', () => {
    const { sim } = a
    const { feet } = sim.player
    /** Ice with water below it, for both. */
    const frozen = (at: { x: number; z: number }): boolean =>
      [a, b].every((one) => one.sim.ice.coverAt(at.x, at.z) > 0.8 && one.sim.water.sim.depthAt(at.x, at.z) > 0.04)
    const { x, z } = Array.from({ length: 60 }, (_, i) => feet.x - 3 + i * 0.1)
      .flatMap((px) => Array.from({ length: 30 }, (_, k) => ({ x: px, z: zAt(px, -1.5 + k * 0.1) })))
      .filter(frozen)
      .reduce((best, at) => (sim.water.sim.depthAt(at.x, at.z) > sim.water.sim.depthAt(best.x, best.z) ? at : best))
    const rock = [...sim.physics.nearby].filter((item) => item.kind === 'rock' && item.body.isEnabled() && item.mass > 6 && item.mass < 14)[0]!
    a.heard.length = b.heard.length = 0
    rock.body.setTranslation({ x, y: sim.water.sim.surfaceAt(x, z)! + 0.25, z }, true)
    rock.body.setLinvel({ x: 0, y: -0.5, z: 0 }, true)
    pass(0.6)
    /** Broken ice and splashes at this place, in the order in which they happened. */
    const seen = (walker: Walker) => walker.heard.flatMap((event) =>
      (event.type === 'ice' || event.type === 'splash') && Math.hypot(event.position.x - x, event.position.z - z) < 0.6 ? [event] : [])
    expect(seen(a).map(({ type }) => type).slice(0, 2)).toEqual(['ice', 'splash'])
    // In deep water the splash finds the ice still whole otherwise, and throws up nothing.
    expect(seen(b).map(({ type }) => type).slice(0, 2)).toEqual(['ice', 'splash'])
    const splash = seen(b)[1]!
    expect(splash.type === 'splash' && splash.itemId === rock.id && splash.drops.length > 8).toBe(true)
  })
})
