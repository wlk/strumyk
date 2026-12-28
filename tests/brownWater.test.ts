import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Building } from '../src/game/systems/building'
import type { StepEvent } from '../src/game/systems/footsteps'
import type { Simulation } from '../src/game/simulation'
import { loadRapier } from '../src/physics/physicsWorld'
import { lumpKey } from '../src/world/daub'
import { terrainMasks } from '../src/world/terrain'
import { halfWidth, zAt } from '../src/world/stream'
import { TestRelay, together, walker, type Walker } from './roomRelay'
import { ofType, startSession, type Session } from './session'

/** Two stretches where the water covers a boot, metres along the stream: sand in the ravine, and a bend of the floodplain full of silt. */
const SAND = { from: 12, to: 16 } as const
const SILT = { from: 70, to: 74 } as const
type Stretch = typeof SAND | typeof SILT

let session: Session
let sim: Simulation

/** The deepest place between the banks: that is where somebody wades. */
const middleAt = (x: number): number => {
  const places = Array.from({ length: 21 }, (_, n) => zAt(x, ((n - 10) / 10) * halfWidth(x)))
  return places.reduce((best, z) => (sim.water.sim.depthAt(x, z) > sim.water.sim.depthAt(x, best) ? z : best))
}
/** All the mud in the water at the moment. */
const mud = (): number => sim.silt.cloud.reduce((sum, here) => sum + here, 0)
const settle = (): void => { for (let t = 0; t < 240 && sim.silt.murky; t += 1 / 15) sim.silt.update(1 / 15) }

/** Wades downstream and returns the steps that went into the water. */
const wade = ({ from, to }: Stretch) => {
  sim.player.teleport(from, middleAt(from))
  session.run(0.4)
  const events = []
  for (let n = 0; n < 40 && sim.player.feet.x < to; n++) {
    const { x, z } = sim.player.feet
    const ahead = x + 0.5
    events.push(...session.run(0.1, { forward: 1, yaw: Math.atan2(x - ahead, z - middleAt(ahead)) }))
  }
  return ofType(events, 'step').filter(({ surface }) => surface === 'water')
}
const stepIn = (x: number, z: number, more: Partial<StepEvent> = {}): StepEvent => ({ type: 'step', surface: 'water', pace: 'walk', position: { x, y: sim.ground.heightAt(x, z), z }, leaves: 0, ...more })

describe('water that is stirred up', () => {
  beforeAll(async () => {
    session = await startSession({ season: 'lateAutumn', weather: 'clear' })
    sim = session.sim
  }, 60_000)
  beforeEach(settle)

  it('begins clear, and gets brown behind somebody who wades', () => {
    expect(sim.silt.murky).toBe(false)
    const steps = wade(SILT)
    const { x, z } = steps.at(-1)!.position
    expect(sim.silt.at(x, z)).toBeGreaterThan(0.15)
    expect(sim.silt.at(SILT.to + 6, middleAt(SILT.to + 6))).toBe(0)
  })

  it('silt clouds it more than sand, and sand is seen as well', () => {
    const [sand, silt] = [SAND, SILT].map(({ from: x }) => {
      const z = middleAt(x)
      settle()
      sim.hear(stepIn(x, z))
      return { mud: terrainMasks(x, z).mud, cloud: sim.silt.at(x, z) }
    })
    expect(sand!.mud).toBeLessThan(silt!.mud * 0.7)
    expect(sand!.cloud).toBeGreaterThan(0.1)
    expect(silt!.cloud).toBeGreaterThan(sand!.cloud * 1.4)
  })

  it('careful feet stir up less than those of a runner', () => {
    const { from: x } = SILT
    const [quiet, walk, run] = (['quiet', 'walk', 'run'] as const).map((pace) => {
      settle()
      const z = middleAt(x)
      sim.hear(stepIn(x, z, { pace }))
      return sim.silt.at(x, z)
    })
    expect(quiet!).toBeLessThan(walk! * 0.7)
    expect(run!).toBeGreaterThan(walk! * 1.3)
  })

  it('stays clear around somebody who stands in it', () => {
    sim.player.teleport(SILT.from, middleAt(SILT.from))
    session.run(1)
    settle()
    session.run(1)
    const { x, z } = sim.player.feet
    expect(sim.water.sim.depthAt(x, z)).toBeGreaterThan(0.02)
    expect(sim.silt.at(x, z)).toBe(0)
  })

  it('the shovel makes it brown where it works in the bed, much more than a boot', () => {
    const z = middleAt(SAND.from)
    sim.hear(stepIn(SAND.from, z))
    const step = mud()
    settle()
    for (const action of ['dig', 'heap'] as const) {
      sim.hear({ type: 'soil', action, position: { x: SAND.from, y: sim.ground.heightAt(SAND.from, z), z }, volume: 0.012 })
      expect(sim.silt.at(SAND.from, z), action).toBeGreaterThan(0.6)
      expect(mud(), action).toBeGreaterThan(step * 3)
      settle()
    }
  })

  it('digging on the bank leaves it clear, and so does soil that stays above it on something', () => {
    const { from: x } = SAND
    const bank = zAt(x, halfWidth(x) + 1.5)
    sim.hear({ type: 'soil', action: 'dig', position: { x, y: sim.ground.heightAt(x, bank), z: bank }, volume: 0.012 })
    expect(sim.silt.murky).toBe(false)
    const z = middleAt(x)
    sim.hear({ type: 'soil', action: 'heap', position: { x, y: sim.ground.heightAt(x, z) + 0.9, z }, volume: 0.012 })
    expect(sim.silt.murky).toBe(false)
  })

  it('others in the room are seen to stir it up as well', () => {
    const { from: x } = SILT
    const z = middleAt(x)
    sim.hear(stepIn(x, z, { pace: 'run' }))
    expect(sim.silt.at(x, z)).toBeGreaterThan(0.2)
    settle()
    sim.hear(stepIn(x, z, { surface: 'ice' }))
    expect(sim.silt.murky).toBe(false)
  })
})

describe('a dam of loose soil in a room', () => {
  /** Metres along the stream. The soil of one drifts away from the other. */
  const DAMS = { mud: SAND.from - 2, soil: SAND.to + 2 } as const
  const relay = new TestRelay()
  let both: readonly [Walker, Walker]
  const player = (spot: number, x: number): Walker => {
    const each = walker({ season: 'lateAutumn', weather: 'clear' }, spot)
    each.sim.player.teleport(x, zAt(x, halfWidth(x) + 1))
    return each
  }
  /** How brown the water gets within some metres of a place. */
  const brownest = ({ sim: { silt, water: { sim: water } } }: Walker, x: number): number => {
    const [first, last] = [water.columnAt(x - 2), water.columnAt(x + 6)]
    return silt.cloud.subarray(first * water.nz, last * water.nz).reduce((most, now) => Math.max(most, now), 0)
  }
  const settleAll = (): void => { for (const { sim: { silt } } of both) for (let t = 0; t < 240 && silt.murky; t += 1 / 15) silt.update(1 / 15) }
  /** Until both have seen as much of it as they are going to. */
  const watch = (x: number, seconds: number): readonly [keeper: number, other: number] => {
    let seen: readonly [number, number] = [0, 0]
    for (let t = 0; t < seconds && Math.min(...seen) < 0.5; t += 0.5) {
      together(relay, both, 0.5)
      seen = [Math.max(seen[0], brownest(both[0], x)), Math.max(seen[1], brownest(both[1], x))]
    }
    return seen
  }

  beforeAll(async () => {
    await loadRapier()
    // The first one looks after the dams, because they came first.
    both = [player(3, SAND.from), player(5, SAND.to)]
    both.forEach((each, n) => {
      each.enter(relay, n === 0 ? { build: 'test', key: null, create: true } : undefined)
      relay.deliver()
    })
    together(relay, both, 1)
  }, 60_000)

  it('clouds the water for all who are there, though only one of them looks after it', () => {
    const x = DAMS.soil
    settleAll()
    together(relay, both, 0.5)
    for (const each of both) expect(brownest(each, x)).toBe(0)
    // Without the event of a shovel: that one makes clouds of its own.
    for (let d = -0.8; d <= 0.8; d += 0.2) for (let n = 0; n < 3; n++) both[0].sim.ground.heap(x, zAt(x, d * halfWidth(x)), 0.025)
    const [keeper, other] = watch(x, 4)
    expect(keeper).toBeGreaterThan(0.2)
    expect(other).toBeGreaterThan(keeper * 0.6)
    expect(other).toBeLessThan(keeper * 1.6)
  }, 60_000)

  it('and so does mud on something that the stream takes away', () => {
    const x = DAMS.mud
    const { sim } = both[0]
    const daub = sim.get(Building).daub
    const middle = zAt(x, 0)
    const surface = sim.water.sim.surfaceAt(x, middle)!
    for (const dz of [-0.3, 0, 0.3]) daub.put({ x, y: surface - 0.05, z: middle + dz }, { x: 0, y: 1, z: 0 }, 0.017)
    // Out of the reach of the stream: whoever scrapes that off clouds nothing.
    daub.put({ x, y: surface + 0.8, z: middle }, { x: 0, y: 1, z: 0 }, 0.017)
    together(relay, both, 0.5)
    settleAll()
    const high = [...daub.all].find(({ at }) => at.y > surface + 0.5)
    if (high) daub.take(lumpKey(high), high.volume)
    together(relay, both, 0.3)
    expect(brownest(both[1], x)).toBe(0)
    const [keeper, other] = watch(x, 8)
    expect(keeper).toBeGreaterThan(0.2)
    expect(other).toBeGreaterThan(keeper * 0.6)
  }, 60_000)

  it('is no cloud for somebody who comes later and is told of the ground as it is by then', () => {
    // Far from the dams, whose soil still goes on its way.
    const x = SILT.from
    both[0].sim.ground.dig(x, zAt(x, 0))
    together(relay, both, 0.2)
    const late = player(7, x)
    late.enter(relay)
    relay.deliver()
    together(relay, [...both, late], 0.5)
    expect(late.said).toEqual(['arrived'])
    expect(late.sim.ground.changeAt(x, zAt(x, 0))).toBeLessThan(-0.02)
    expect(brownest(late, x)).toBe(0)
  }, 60_000)
})
