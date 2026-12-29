import { beforeAll, describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS, type Settings } from '../src/config/settings'
import { readWalk, writeWalk } from '../src/game/savedWalk'
import type { Simulation } from '../src/game/simulation'
import { Environment } from '../src/game/systems/environment'
import { Rainwater } from '../src/game/systems/rainwater'
import { loadRapier, STEP } from '../src/physics/physicsWorld'
import { layout, reload, run, start, VIEW } from './savedWalks'
import { goesOn, ofType, startSession, type Session } from './session'
import { AT_ONCE, TestRelay, together, walker } from './roomRelay'
import { TOWER } from '../src/world/site'

/** A natural hollow beside the stream, 9 cm deep, and a level place without any. */
const HOLLOW = { x: -0.8, z: -6.1 } as const
const LEVEL = { x: 14, z: -6.5 } as const
/** No puddle is near this one, not even in winter. */
const DRY = { x: 4, z: -7 } as const
const RAIN: Partial<Settings> = { season: 'summer', weather: 'rain', intensity: 1 }
const CLEAR: Partial<Settings> = { season: 'summer', weather: 'clear', intensity: 1 }

const deepest = (sim: Simulation, { x, z }: { readonly x: number; readonly z: number }, within = 0.8): number => {
  let most = 0
  for (let dx = -within; dx <= within; dx += 0.1) for (let dz = -within; dz <= within; dz += 0.1) most = Math.max(most, sim.water.sim.depthAt(x + dx, z + dz))
  return most
}
/** Season and weather change as they do for a player. Only they and the rain on the ground go on. */
const weather = ({ sim }: Session, patch: Partial<Settings>, seconds: number): void => {
  sim.configure({ ...DEFAULT_SETTINGS, ...patch })
  goesOn(sim, [Environment, Rainwater], seconds)
}
const dig = (sim: Simulation, { x, z }: { readonly x: number; readonly z: number }): void => {
  for (const dx of [-0.3, 0, 0.3]) for (let n = 0; n < 3; n++) sim.ground.dig(x + dx, z)
}

describe('rain on the ground', () => {
  let session: Session
  let sim: Simulation
  beforeAll(async () => {
    session = await startSession({ season: 'summer', weather: 'clear' })
    sim = session.sim
  }, 60_000)

  it('in a dry summer there is none', () => {
    session.run(0.5)
    expect(deepest(sim, HOLLOW)).toBe(0)
    expect(sim.get(Rainwater).gathered).toBe(0)
  })

  it('a shower makes the stream run brown, until the water has come down from the slopes', () => {
    const rain = sim.get(Rainwater)
    expect(rain.runoff).toBe(0)
    weather(session, RAIN, 20)
    expect(rain.runoff).toBeLessThan(0.3)
    weather(session, RAIN, 90)
    expect(rain.runoff).toBeGreaterThan(0.8)
    weather(session, CLEAR, 60)
    expect(rain.runoff).toBeGreaterThan(0.2)
    weather(session, CLEAR, 400)
    expect(rain.runoff).toBeLessThan(0.05)
  })

  it('a hole beside the stream fills in the rain, and whoever steps into it steps into water', () => {
    sim.player.teleport(LEVEL.x + 1.6, LEVEL.z)
    dig(sim, LEVEL)
    weather(session, RAIN, 60)
    expect(deepest(sim, LEVEL)).toBeGreaterThan(0.1)
    expect(deepest(sim, HOLLOW)).toBeGreaterThan(0.05)
    // Rain does not get into the tower, whatever the ground is like in there.
    expect(deepest(sim, TOWER, 2)).toBe(0)
    // In to the far side, which is too steep to walk up, and out again.
    const steps = [1, -1].flatMap((forward) => ofType(session.run(1.2, { forward, yaw: Math.PI / 2 }), 'step'))
    expect(steps.some(({ surface }) => surface === 'water')).toBe(true)
  })

  it('and in the sun it seeps away again, last of all what is left in the hole', () => {
    weather(session, CLEAR, 240)
    expect(deepest(sim, HOLLOW)).toBeGreaterThan(0.02)
    weather(session, CLEAR, 1500)
    expect(deepest(sim, HOLLOW)).toBe(0)
    expect(deepest(sim, LEVEL)).toBeLessThan(0.03)
  })
})

describe('in hard frost', () => {
  it('a puddle is ice that stays as it is, and nothing runs into a fresh hole', async () => {
    const session = await startSession({ season: 'winter', weather: 'clear' })
    const { sim } = session
    const before = deepest(sim, HOLLOW)
    expect(before).toBeGreaterThan(0.015)
    sim.player.teleport(DRY.x + 1.6, DRY.z)
    dig(sim, DRY)
    weather(session, { season: 'winter', weather: 'clear' }, 90)
    expect(deepest(sim, DRY)).toBe(0)
    expect(deepest(sim, HOLLOW)).toBeCloseTo(before, 3)
    // With the thaw it fills like any other.
    weather(session, { season: 'lateAutumn', weather: 'rain', intensity: 1 }, 60)
    expect(deepest(sim, DRY)).toBeGreaterThan(0.05)
  }, 60_000)
})

describe('puddles of an earlier walk', () => {
  beforeAll(loadRapier)

  it('are there again after a reload, though the weather alone would not have made them', () => {
    const sim = start()
    sim.get(Rainwater).stands(0.09)
    const walk = sim.remember(VIEW)
    expect(walk.rain).toBeCloseTo(0.09, 3)
    const again = reload(walk)
    again.settleEnvironment()
    for (const each of [sim, again]) run(each, STEP)
    expect(again.get(Rainwater).gathered).toBeCloseTo(0.09, 3)
    expect(deepest(again, HOLLOW)).toBeCloseTo(deepest(sim, HOLLOW), 2)
    expect(deepest(again, HOLLOW)).toBeGreaterThan(0.06)
    expect(readWalk(writeWalk(walk), layout)!.rain).toBeCloseTo(0.09, 3)
  }, 60_000)

  it('are what a player finds who comes into a room later', () => {
    const relay = new TestRelay()
    const [a, b] = [walker({ season: 'autumn', weather: 'clear' }, 3, null, AT_ONCE), walker({ season: 'summer', weather: 'clear' }, 5, null, AT_ONCE)]
    a.sim.get(Rainwater).stands(0.09)
    a.enter(relay, { build: 'test', key: null, create: true })
    relay.deliver()
    b.enter(relay)
    relay.deliver()
    together(relay, [a, b], 0.5)
    const [there, here] = [a, b].map(({ sim }) => sim.get(Rainwater).gathered)
    expect(here!).toBeGreaterThan(0.08)
    expect(here!).toBeCloseTo(there!, 3)
  }, 60_000)
})
