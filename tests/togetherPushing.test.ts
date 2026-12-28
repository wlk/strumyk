import { beforeAll, expect, it } from 'vitest'
import { length, sub, vec3 } from '../src/core/math'
import { Pushing } from '../src/game/systems/pushing'
import { loadRapier, STEP, type Item } from '../src/physics/physicsWorld'
import { terrainHeight } from '../src/world/terrain'
import { TestRelay, walker, type Walker } from './roomRelay'

beforeAll(loadRapier)

/** Metres between somebody and the rock. */
const AWAY = 0.7
const PITCH = -1

/** On level ground, so that both can stand there. */
const rockBetween = ({ sim }: Walker): Item => {
  const isLevel = ({ body }: Item): boolean => {
    const { x, z } = body.translation()
    return Math.max(...[[AWAY, 0], [-AWAY, 0], [0, AWAY], [0, -AWAY]].map(([dx, dz]) => Math.abs(terrainHeight(x + dx!, z + dz!) - terrainHeight(x, z)))) < 0.12
  }
  return [...sim.physics.nearby].find((item) => item.kind === 'rock' && item.mass > 6 && item.mass < 20 && item.body.isSleeping() && isLevel(item))!
}

it('a rock that two want to push goes with one of them, and lies in the same place for both', () => {
  const relay = new TestRelay()
  const [a, b] = [walker({}, 3), walker({}, 5)]
  a.enter(relay, { build: 'test', key: null, create: true })
  relay.deliver()
  b.enter(relay)
  relay.deliver()
  const go = (seconds: number): void => {
    for (let t = 0; t < seconds; t += STEP) {
      a.step({ yaw: 0 }, PITCH)
      b.step({ yaw: Math.PI / 2 }, PITCH)
      relay.deliver()
    }
  }
  go(1)
  const rock = rockBetween(a)
  expect(rock).toBeDefined()
  const { x, z } = rock.body.translation()
  a.sim.player.teleport(x, z + AWAY)
  b.sim.player.teleport(x + AWAY, z)
  go(1)
  for (const { sim } of [a, b]) sim.get(Pushing).press('kick')
  go(0.5)
  for (const { sim } of [a, b]) expect(sim.hands.shoving?.item?.id).toBe(rock.id)
  go(2.5)
  expect([a, b].filter(({ sim }) => sim.hands.shoving !== null)).toHaveLength(1)
  const placeIn = ({ sim }: Walker) => sim.physics.items.get(rock.id)!.body.translation()
  expect(length(sub(placeIn(a), vec3(x, placeIn(a).y, z)))).toBeGreaterThan(0.2)
  for (const { sim } of [a, b]) sim.get(Pushing).release('kick')
  go(3)
  expect(length(sub(placeIn(a), placeIn(b)))).toBeLessThan(0.03)
}, 120_000)
