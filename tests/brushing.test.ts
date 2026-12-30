import { beforeAll, describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS } from '../src/config/settings'
import { levelDistance } from '../src/core/math'
import type { GameEvent } from '../src/game/events'
import { loadRapier, STEP } from '../src/physics/physicsWorld'
import type { MoveIntent } from '../src/player/player'
import { createLayout } from '../src/world/layout'
import { speciesIndex } from '../src/world/treeSkeleton'
import { TestRelay, walker } from './roomRelay'
import { ofType, startSession } from './session'

beforeAll(loadRapier)

const EAST = -Math.PI / 2
/** A sapling on level ground at location 2, with twigs down to the hips. */
const SAPLING = createLayout(7).trees.find(({ x, species }) => species === speciesIndex('sapling') && Math.abs(x - 57.8) < 0.01)!
/** Beside its stem, on the way east. */
const WEST_OF_IT = { x: SAPLING.x - 1.6, z: SAPLING.z + 0.45 }
const SUMMER_RAIN = { season: 'summer', weather: 'rain', wind: 0 } as const

const dropsIn = (events: readonly GameEvent[]): number => ofType(events, 'brush').flatMap(({ sprinkles }) => sprinkles).reduce((sum, { drops }) => sum + drops, 0)

describe('walking through twigs', () => {
  // One forest for all of it: growing one takes seconds.
  it('drops their water in rain, but not on a dry day and not on somebody who only stands there', async () => {
    const { sim, run } = await startSession({ ...SUMMER_RAIN, weather: 'clear' })
    const pass = (intent: Partial<MoveIntent>): readonly GameEvent[] => {
      sim.teleport(WEST_OF_IT.x, WEST_OF_IT.z)
      run(0.5, { yaw: EAST })
      return run(1.6, { yaw: EAST, ...intent })
    }
    expect(dropsIn(pass({ forward: 1 }))).toBe(0)
    sim.configure({ ...DEFAULT_SETTINGS, ...SUMMER_RAIN })
    sim.settleEnvironment()
    for (let n = 0; n < 40; n++) sim.forest.update(0.5, { ...sim.environment, settling: true })
    // Right among the twigs. The body of somebody who stands still creeps by a hair's breadth.
    sim.teleport(SAPLING.x - 0.3, SAPLING.z + 0.45)
    run(1, { yaw: EAST })
    expect(dropsIn(run(4, { yaw: EAST }))).toBe(0)
    // They were full of water all the time.
    expect(dropsIn(run(0.4, { yaw: EAST, forward: 1 }))).toBeGreaterThan(20)
    for (let n = 0; n < 60; n++) sim.forest.update(0.5, { ...sim.environment, settling: true })
    const events = pass({ forward: 1 })
    expect(dropsIn(events)).toBeGreaterThan(40)
    for (const { position } of ofType(events, 'brush')) expect(levelDistance(position, SAPLING)).toBeLessThan(2.5)
  })

  it('is seen by the others in the room, who work it out for themselves', () => {
    const relay = new TestRelay()
    const [a, b] = [walker(SUMMER_RAIN), walker(SUMMER_RAIN)]
    a.enter(relay)
    relay.deliver()
    b.enter(relay)
    relay.deliver()
    a.sim.teleport(WEST_OF_IT.x, WEST_OF_IT.z)
    b.sim.teleport(WEST_OF_IT.x - 2, WEST_OF_IT.z)
    const play = (seconds: number, intent: Partial<MoveIntent> = {}): void => {
      for (let t = 0; t < seconds; t += STEP) {
        a.step({ yaw: EAST, ...intent })
        b.step({ yaw: EAST })
        relay.deliver()
      }
    }
    play(1)
    b.heard.length = 0
    play(1.8, { forward: 1 })
    expect(dropsIn(b.heard)).toBeGreaterThan(40)
    for (const { position } of ofType(b.heard, 'brush')) expect(position.x).toBeGreaterThan(WEST_OF_IT.x)
  })
})
