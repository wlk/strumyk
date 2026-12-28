import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Building } from '../src/game/systems/building'
import type { StepEvent } from '../src/game/systems/footsteps'
import type { Simulation } from '../src/game/simulation'
import { lumpKey } from '../src/world/daub'
import { terrainMasks } from '../src/world/terrain'
import { halfWidth, zAt } from '../src/world/stream'
import { TestRelay, together, walker } from './roomRelay'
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
  /** How brown the water gets within some metres of it. */
  const brownest = ({ silt, water: { sim: water } }: Simulation): number => {
    const [first, last] = [water.columnAt(SAND.from - 4), water.columnAt(SAND.from + 8)]
    return silt.cloud.subarray(first * water.nz, last * water.nz).reduce((most, now) => Math.max(most, now), 0)
  }
  /** Two players who stand on the bank beside it. */
  const onTheBank = () => {
    const relay = new TestRelay()
    const both = [walker({ season: 'lateAutumn', weather: 'clear' }, 3), walker({ season: 'lateAutumn', weather: 'clear' }, 5)] as const
    both.forEach(({ sim: { player } }, n) => {
      const x = SAND.from + n * 2
      player.teleport(x, zAt(x, halfWidth(x) + 1))
    })
    return { relay, both, enter: (n: 0 | 1): void => { both[n].enter(relay, n === 0 ? { build: 'test', key: null, create: true } : undefined); relay.deliver() } }
  }

  it('clouds the water for all who are there, though only one of them looks after it', () => {
    const { relay, both, enter } = onTheBank()
    enter(0)
    enter(1)
    together(relay, both, 3)
    for (const { sim } of both) expect(brownest(sim)).toBe(0)
    // Without the event of a shovel: that one makes clouds of its own.
    const { from: x } = SAND
    for (let d = -0.8; d <= 0.8; d += 0.2) for (let n = 0; n < 3; n++) both[0].sim.ground.heap(x, zAt(x, d * halfWidth(x)), 0.025)
    together(relay, both, 4)
    const [keeper, other] = both.map(({ sim }) => brownest(sim))
    expect(keeper!).toBeGreaterThan(0.2)
    expect(other!).toBeGreaterThan(keeper! * 0.6)
    expect(other!).toBeLessThan(keeper! * 1.6)
  }, 60_000)

  it('and so does mud on something that the stream takes away', () => {
    const { relay, both, enter } = onTheBank()
    enter(0)
    enter(1)
    together(relay, both, 3)
    const { from: x } = SAND
    const { sim } = both[0]
    const daub = sim.get(Building).daub
    const middle = zAt(x, 0)
    const surface = sim.water.sim.surfaceAt(x, middle)!
    for (const dz of [-0.3, 0, 0.3]) daub.put({ x, y: surface - 0.05, z: middle + dz }, { x: 0, y: 1, z: 0 }, 0.017)
    // Out of the reach of the stream: whoever scrapes that off clouds nothing.
    daub.put({ x, y: surface + 0.8, z: middle }, { x: 0, y: 1, z: 0 }, 0.017)
    together(relay, both, 0.5)
    for (const { sim: { silt } } of both) for (let t = 0; t < 240 && silt.murky; t += 1 / 15) silt.update(1 / 15)
    const high = [...daub.all].find(({ at }) => at.y > surface + 0.5)
    if (high) daub.take(lumpKey(high), high.volume)
    together(relay, both, 0.3)
    expect(brownest(both[1].sim)).toBe(0)
    let [keeper, other] = [0, 0]
    for (let n = 0; n < 16; n++) {
      together(relay, both, 0.5)
      keeper = Math.max(keeper, brownest(both[0].sim))
      other = Math.max(other, brownest(both[1].sim))
    }
    expect(keeper).toBeGreaterThan(0.2)
    expect(other).toBeGreaterThan(keeper * 0.6)
  }, 60_000)

  it('is no cloud for somebody who comes later and is told of the ground as it is by then', () => {
    const { relay, both, enter } = onTheBank()
    const { from: x } = SAND
    both[0].sim.ground.dig(x, zAt(x, 0))
    enter(0)
    together(relay, [both[0]], 1)
    enter(1)
    together(relay, both, 1)
    expect(both[1].sim.ground.changeAt(x, zAt(x, 0))).toBeLessThan(-0.02)
    expect(brownest(both[1].sim)).toBe(0)
  }, 60_000)
})
