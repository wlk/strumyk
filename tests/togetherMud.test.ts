import { beforeAll, expect, it } from 'vitest'
import { vec3 } from '../src/core/math'
import { Boots } from '../src/game/systems/boots'
import { loadRapier } from '../src/physics/physicsWorld'
import type { MoveIntent } from '../src/player/player'
import { placeIn, TOWER } from '../src/world/site'
import { halfWidth, zAt } from '../src/world/stream'
import { SITE_LEVEL } from '../src/world/terrain'
import { TestRelay, walker } from './roomRelay'

beforeAll(loadRapier)

it('others see the mud on the boots of a player, and the prints that they leave on a floor', () => {
  const relay = new TestRelay()
  const [here, there] = [walker({ weather: 'overcast' }, 3), walker({ weather: 'overcast' }, 5)]
  here.enter(relay, { build: 'test', key: null, create: true })
  relay.deliver()
  there.enter(relay)
  relay.deliver()
  const play = (seconds: number, intent: Partial<MoveIntent> = {}): void => {
    for (let t = 0; t < seconds; t += 1 / 60) {
      here.step(intent)
      there.step()
      relay.deliver()
    }
  }
  const { sim } = here
  // Along the muddy bank at 82.5 m.
  sim.player.teleport(81, zAt(81, -(halfWidth(81) + 0.6)))
  play(0.3)
  play(1.4, { forward: 1, yaw: -Math.PI / 2 - 0.35 })
  play(1)
  const { dirt } = sim.get(Boots)
  expect(dirt.boots).toBeGreaterThan(0.55)
  const seen = there.sim.companions.get(here.shared.player)!.now.dirt
  expect(seen.boots).toBeCloseTo(dirt.boots, 1)
  expect(seen.trousers).toBeCloseTo(dirt.trousers, 1)
  // Up in the tower, on the planks of the first floor.
  const [x, z] = placeIn(TOWER, -1.6, -1.5)
  const [toX, toZ] = placeIn(TOWER, 1.2, -1.5)
  sim.player.resume(vec3(x, SITE_LEVEL + TOWER.floors[1], z), false)
  play(1.6, { forward: 1, yaw: Math.atan2(x - toX, z - toZ) })
  const onFloor = (marks: typeof sim.marks) => marks.slots.filter((mark) => mark !== null && mark.on !== null && mark.mud > 0)
  const [own, theirs] = [onFloor(sim.marks), onFloor(there.sim.marks)]
  expect(own.length).toBeGreaterThan(2)
  expect(theirs).toHaveLength(own.length)
  theirs.forEach((mark, n) => {
    expect(mark!.on).toBeCloseTo(own[n]!.on!, 2)
    expect(mark!.mud).toBeCloseTo(own[n]!.mud, 2)
    expect(mark!.x).toBeCloseTo(own[n]!.x, 2)
  })
}, 120_000)
