import { beforeAll, describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS } from '../src/config/settings'
import { Simulation, type GameEvent } from '../src/game/simulation'
import { loadRapier, STEP } from '../src/physics/physicsWorld'
import { IDLE } from '../src/player/player'
import { LANDMARKS } from '../src/world/landmarks'
import { createLayout } from '../src/world/layout'
import { WORLD } from '../src/world/stream'

let sim: Simulation
const discoveries = (seconds: number): readonly string[] => {
  const events: GameEvent[] = []
  for (let t = 0; t < seconds; t += STEP) {
    sim.step(IDLE, 0)
    events.push(...sim.takeEvents())
  }
  return events.flatMap((event) => (event.type === 'discovery' ? [event.landmark.id] : []))
}
const known = (): readonly string[] => sim.discovered.map(({ id }) => id)

/** These tests build on each other like a short walk. */
describe('discoveries on a walk', () => {
  const oaks = LANDMARKS.find(({ id }) => id === 'oaks')!

  beforeAll(async () => {
    await loadRapier()
    sim = new Simulation(createLayout(), DEFAULT_SETTINGS, { settleSeconds: 0.2, waterSeconds: 0.2 }, 2)
  }, 60_000)

  it('begins with nothing on the map', () => {
    expect(discoveries(0.6)).toEqual([])
    expect(known()).toEqual([])
  })

  it('reports a place once and remembers it', () => {
    sim.player.teleport(oaks.x + 2, oaks.z + 2)
    expect(discoveries(0.6)).toEqual(['oaks'])
    expect(discoveries(0.6)).toEqual([])
    sim.player.teleport(90, 0)
    discoveries(0.6)
    expect(known()).toEqual(['oaks'])
  })

  it('shows the shovel where it lies now, but not while it is carried', () => {
    const shovel = sim.physics.items.get(sim.shovelId)!
    const { x, z } = shovel.body.translation()
    sim.player.teleport(x + 1.5, z)
    expect(discoveries(0.6)).toContain('shovel')
    const mark = () => sim.discovered.find(({ id }) => id === 'shovel')
    expect(mark()).toMatchObject({ x, z })
    sim.physics.setStored(shovel, true)
    expect(mark()).toBeUndefined()
    sim.physics.setStored(shovel, false)
    shovel.body.setTranslation({ x: x + 3, y: 2, z }, true)
    expect(mark()!.x).toBeCloseTo(x + 3, 4)
    expect(sim.gear.hands.take(sim.shovelId)).toBe('held')
    expect(mark(), 'in the hand').toBeUndefined()
    sim.gear.putDown()
    expect(mark(), 'put down').toBeDefined()
  })

  it('does not give away where a lost shovel turns up again', () => {
    sim.player.teleport(90, 0)
    const shovel = sim.physics.items.get(sim.shovelId)!
    shovel.body.setTranslation({ x: WORLD.maxX - 1, y: 5, z: 0 }, true)
    discoveries(1.2)
    const { x, z } = shovel.body.translation()
    expect(x, 'back at a hiding place').toBeLessThan(0)
    expect(known()).not.toContain('shovel')
    sim.player.teleport(x + 1.5, z)
    expect(discoveries(0.6)).toContain('shovel')
  })
})
