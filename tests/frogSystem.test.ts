import { beforeAll, describe, expect, it, vi } from 'vitest'
import { DEFAULT_SETTINGS } from '../src/config/settings'
import { concernsOthers } from '../src/game/events'
import type { GameEvent } from '../src/game/simulation'
import { Frogs } from '../src/game/systems/frogs'
import { Sitting } from '../src/game/systems/sitting'
import { extentOf } from '../src/world/places'
import { halfWidth, zAt } from '../src/world/stream'
import { gap } from './frogPond'
import { goesOn, ofType, startSession, type Session } from './session'

const POND_X = (() => { const [from, to] = extentOf('pond'); return (from + to) / 2 })()

describe('frogs in the forest', () => {
  let spring: Session
  /** What there was to hear until everybody had come. */
  let arrival: readonly GameEvent[]
  beforeAll(async () => {
    spring = await startSession({ season: 'spring', weather: 'overcast' })
    spring.sim.settleEnvironment()
    spring.sim.teleport(POND_X, zAt(POND_X, halfWidth(POND_X) + 3))
    spring.run(0.5)
    goesOn(spring.sim, [Frogs], 25)
    arrival = spring.run(0.5)
  }, 60_000)

  it('sit at the pond, on dry ground beside still water', () => {
    const { sim } = spring
    const { frogs } = sim.get(Frogs).life
    expect(frogs.length).toBeGreaterThan(2)
    for (const { x, y, z } of frogs.filter(({ doing }) => doing === 'sits')) {
      expect(y).toBeCloseTo(sim.ground.heightAt(x, z), 2)
      expect(sim.water.sim.depthAt(x, z)).toBeLessThan(0.02)
    }
  })

  it('call from all around the pond while the player stands still', () => {
    const calls = ofType(arrival, 'call').filter(({ voice }) => voice === 'moorFrog')
    expect(calls.length).toBeGreaterThan(5)
    expect(calls.every(({ position }) => Math.abs(position.x - POND_X) < 70 && Number.isFinite(position.y))).toBe(true)
  })

  it('leap away from the player with a plop that is only heard here, and change nothing in the forest', () => {
    const { sim, run } = spring
    const frog = sim.get(Frogs).life.frogs.find(({ doing }) => doing === 'sits')!
    const { x, z } = frog
    const murky = sim.silt.at(x, z)
    const events: GameEvent[] = []
    // Beside it all at once: that is nearer than any frog lets somebody come.
    sim.teleport(x, z + (z > zAt(x, 0) ? 0.5 : -0.5))
    events.push(...run(2.5))
    expect(sim.get(Frogs).life.frogs.find(({ id }) => id === frog.id)?.doing).not.toBe('sits')
    const plops = ofType(events, 'plop')
    expect(plops.length).toBeGreaterThan(0)
    const [plop] = plops
    expect(gap(plop!.position, { x, z })).toBeLessThan(2)
    expect(plop!.drops.length).toBeGreaterThan(2)
    expect(plop!.drops.length).toBeLessThan(30)
    expect(events.filter(concernsOthers).filter(({ type }) => type === 'splash')).toEqual([])
    expect(concernsOthers(plop!)).toBe(false)
    expect(sim.silt.at(x, z)).toBeCloseTo(murky, 5)
  })

  it('let a stone in the water scare them', () => {
    const { sim } = spring
    sim.teleport(POND_X, zAt(POND_X, halfWidth(POND_X) + 3))
    // The one that leapt is under water, the others still sit where they were.
    spring.run(0.5)
    const { life } = sim.get(Frogs)
    const frog = life.frogs.find(({ doing }) => doing === 'sits' || doing === 'floats')!
    const stone = [...sim.physics.nearby].filter(({ kind }) => kind === 'rock').toSorted((a, b) => b.mass - a.mass)[0]!
    const level = sim.water.sim.surfaceAt(POND_X, zAt(POND_X, 0))!
    // Straight above water near it.
    const inward = { x: frog.x + (POND_X - frog.x) * 0.1, z: frog.z + (zAt(frog.x, 0) - frog.z) * 0.4 }
    stone.body.setTranslation({ x: inward.x, y: level + 1.5, z: inward.z }, true)
    const events = spring.run(2)
    expect(ofType(events, 'splash').length).toBeGreaterThan(0)
    expect(['sits', 'floats']).not.toContain(life.frogs.find(({ id }) => id === frog.id)?.doing)
  })

  it('do not wait until somebody digs under them', () => {
    const { sim, run } = spring
    sim.teleport(POND_X, zAt(POND_X, halfWidth(POND_X) + 3))
    run(0.2)
    goesOn(sim, [Frogs], 60)
    const { life } = sim.get(Frogs)
    const { id, x, y, z } = life.frogs.find(({ doing }) => doing === 'sits')!
    // Another player does it: nobody walks here.
    sim.hear({ type: 'soil', action: 'dig', position: { x: x + 0.4, y, z }, volume: 0.004 })
    run(1)
    expect(life.frogs.find((frog) => frog.id === id)?.doing ?? 'gone').not.toBe('sits')
  })

  it('hardly mind somebody who has been sitting still for a while', () => {
    const { sim, run } = spring
    sim.teleport(POND_X, zAt(POND_X, halfWidth(POND_X) + 3))
    run(0.2)
    goesOn(sim, [Frogs], 60)
    const { life } = sim.get(Frogs)
    const { id, x, z } = life.frogs.find(({ doing, self }) => doing === 'sits' && self.shyness > 0.75)!
    const doing = (): string => life.frogs.find((frog) => frog.id === id)?.doing ?? 'gone'
    // There is no seat beside every frog, and all that counts is how long somebody has been still.
    const quiet = vi.spyOn(sim.get(Sitting), 'stillness', 'get').mockReturnValue(1)
    sim.player.teleport(x, z + (z > zAt(x, 0) ? 0.55 : -0.55))
    run(1.5)
    expect(doing()).toBe('sits')
    quiet.mockReturnValue(0)
    run(1.5)
    expect(doing()).not.toBe('sits')
    quiet.mockRestore()
  })

  it('are gone in late autumn', () => {
    const { sim, run } = spring
    sim.configure({ ...DEFAULT_SETTINGS, season: 'lateAutumn', weather: 'fog' })
    sim.teleport(POND_X, zAt(POND_X, halfWidth(POND_X) + 3))
    // With the back to the pond: nobody goes away in view.
    const events = run(3, { yaw: Math.PI })
    expect(sim.get(Frogs).life.frogs).toEqual([])
    expect(sim.get(Frogs).spawn.clumps).toEqual([])
    expect(ofType(events, 'call').filter(({ voice }) => voice === 'moorFrog' || voice === 'waterFrog')).toEqual([])
  })
})
