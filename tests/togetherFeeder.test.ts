import { beforeAll, describe, expect, it } from 'vitest'
import { distance, levelDistance } from '../src/core/math'
import { loadRapier } from '../src/physics/physicsWorld'
import { FEEDER, HIDE } from '../src/world/feeder'
import { placeIn, type Frame } from '../src/world/site'
import { TestRelay, walker } from './roomRelay'

beforeAll(loadRapier)

/** Where the second player in a room comes into the forest: so far from the first one, metres, and in this direction, radians. */
const ARRIVES = { beside: 1.4, angle: 2.4 } as const

describe('a friend who comes later, while somebody watches the animals', () => {
  /** The first one stands so that this place would be the one of the second. How far that one gets in whichever direction is free, metres. */
  const arriveAt = (frame: Frame, a: number, b: number): { readonly apart: number; readonly gets: number } => {
    const [x, z] = placeIn(frame, a, b)
    const relay = new TestRelay()
    const [first, second] = [walker({}, 3), walker({}, 5)]
    first.sim.teleport(x - Math.cos(ARRIVES.angle) * ARRIVES.beside, z - Math.sin(ARRIVES.angle) * ARRIVES.beside)
    for (let n = 0; n < 30; n++) first.step()
    first.enter(relay, { build: 'test', key: null, create: true })
    relay.deliver()
    second.enter(relay)
    relay.deliver()
    expect(second.said).toEqual(['arrived'])
    const { player } = second.sim
    const { feet } = player
    const gets = Array.from({ length: 8 }, (_, n) => {
      player.resume(feet, false)
      for (let step = 0; step < 72; step++) second.step({ forward: 1, yaw: (n / 8) * Math.PI * 2 })
      return levelDistance(player.feet, feet)
    })
    return { apart: distance(first.sim.player.feet, feet), gets: Math.max(...gets) }
  }

  it.each([['the wall of the hide', HIDE, 0.3, -0.3], ['the tray of the feeder', FEEDER, 0.2, 0.1]] as const)('is beside them and can walk, although that place is in %s', (_, frame, a, b) => {
    const { apart, gets } = arriveAt(frame, a, b)
    expect(apart).toBeLessThan(2.6)
    expect(gets).toBeGreaterThan(1.2)
  }, 120_000)
})
