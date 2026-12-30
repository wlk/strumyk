import { beforeAll, describe, expect, it } from 'vitest'
import type { Simulation } from '../src/game/simulation'
import { Logbook } from '../src/game/systems/logbook'
import { Watching } from '../src/game/systems/watching'
import { loadRapier } from '../src/physics/physicsWorld'
import { zAt } from '../src/world/stream'
import { reload, run, start, VIEW } from './savedWalks'

const EAST = -Math.PI / 2
/** Open ground on the floodplain. */
const MEADOW = 212

describe('the logbook of a walk', () => {
  let sim: Simulation
  const logged = () => sim.get(Logbook).logged
  /** What a few seconds add to it. */
  const during = (act: () => void) => {
    const before = logged()
    act()
    const after = logged()
    return { seconds: after.seconds - before.seconds, metres: after.metres - before.metres }
  }
  const walk = (seconds: number) => () => run(sim, seconds, { forward: 1, yaw: EAST })

  beforeAll(async () => {
    await loadRapier()
    sim = start()
    sim.teleport(MEADOW, zAt(MEADOW, -6))
    run(sim, 0.5)
  }, 60_000)

  it('counts the time, and every metre on foot', () => {
    const from = sim.player.feet
    const { seconds, metres } = during(walk(4))
    const { x, z } = sim.player.feet
    const straight = Math.hypot(x - from.x, z - from.z)
    expect(straight).toBeGreaterThan(4)
    expect(seconds).toBeCloseTo(4, 1)
    expect(metres).toBeGreaterThan(straight - 0.05)
    expect(metres).toBeLessThan(straight * 1.1 + 0.2)
  })

  it('counts nobody as walking who stands, or is suddenly somewhere else', () => {
    run(sim, 1.5)
    expect(during(() => run(sim, 2)).metres).toBeLessThan(0.05)
    const jump = during(() => {
      sim.teleport(MEADOW + 30, zAt(MEADOW + 30, -6))
      run(sim, 0.5)
    })
    expect(jump.metres).toBeLessThan(0.05)
  })

  it('counts nothing while nobody plays: behind the settings, or during the flight over the forest', () => {
    const book = sim.get(Logbook)
    book.pause(true)
    expect(during(walk(1))).toEqual({ seconds: 0, metres: 0 })
    book.pause(false)
    sim.get(Watching).watch({ x: sim.player.feet.x + 5, y: 5, z: 0, yaw: 0 })
    expect(during(() => run(sim, 1))).toEqual({ seconds: 0, metres: 0 })
    sim.get(Watching).watch(null)
    // The metres from in between are not made up for either.
    expect(during(() => run(sim, 0.1)).metres).toBeLessThan(0.1)
  })

  it('goes on after a reload', () => {
    const before = logged()
    const after = reload(sim.remember(VIEW))
    expect(after.get(Logbook).logged.seconds).toBeCloseTo(before.seconds, 0)
    expect(after.get(Logbook).logged.metres).toBeCloseTo(before.metres, 0)
    run(after, 1, { forward: 1, yaw: EAST })
    expect(after.get(Logbook).logged.seconds).toBeGreaterThan(before.seconds + 0.9)
    expect(after.get(Logbook).logged.metres).toBeGreaterThan(before.metres + 0.5)
  })
})
