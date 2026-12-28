import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { SplashEvent } from '../src/game/systems/splashes'
import type { GameEvent, Simulation } from '../src/game/simulation'
import { Rainwater } from '../src/game/systems/rainwater'
import { halfWidth, zAt } from '../src/world/stream'
import { ofType, startSession, type Session } from './session'

/** A natural hollow beside the stream, up to 9 cm deep and about 2 m wide, and a place without water. */
const PUDDLE = { x: -0.8, z: -6.1 } as const
const DRY = { x: 4, z: -7 } as const
/** Looking downstream. */
const EAST = -Math.PI / 2

let session: Session
let sim: Simulation

const water = (): number => {
  let sum = 0
  for (let dx = -2; dx <= 2; dx += 0.1) for (let dz = -2; dz <= 2; dz += 0.1) sum += sim.water.sim.depthAt(PUDDLE.x + dx, PUDDLE.z + dz)
  return sum * 10
}
const standAt = ({ x, z }: { readonly x: number; readonly z: number }): void => {
  sim.player.teleport(x, z)
  session.run(0.5)
}
/** What boots splash. Rocks fall into the stream meanwhile, somewhere else. */
const splashesOf = (events: readonly GameEvent[]): readonly SplashEvent[] => ofType(events, 'splash').filter(({ itemId }) => itemId === null)
const jump = (): readonly SplashEvent[] => splashesOf([...session.run(1 / 60, { jump: true }), ...session.run(1)])
const deepest = (x: number): number => {
  const places = Array.from({ length: 21 }, (_, n) => zAt(x, ((n - 10) / 10) * halfWidth(x)))
  return places.reduce((best, z) => (sim.water.sim.depthAt(x, z) > sim.water.sim.depthAt(x, best) ? z : best))
}

describe('boots in the water', () => {
  beforeAll(async () => {
    session = await startSession({ season: 'autumn', weather: 'clear' })
    sim = session.sim
  }, 60_000)
  beforeEach(() => {
    sim.get(Rainwater).stands(0.09)
    session.run(0.1)
  })

  it('a jump in a puddle sends the water flying, wets the ground around and stirs up the mud', () => {
    standAt(PUDDLE)
    const [before, marks] = [water(), sim.wetMarks.all.length]
    expect(before).toBeGreaterThan(50)
    const [splash, ...more] = jump()
    expect(more).toHaveLength(0)
    expect(splash!.strength).toBeGreaterThan(0.6)
    expect(splash!.drops.length).toBeGreaterThan(50)
    expect(splash!.position.x).toBeCloseTo(sim.player.feet.x, 1)
    expect(splash!.drops.filter(({ inWater }) => !inWater).length).toBeGreaterThan(15)
    session.run(1)
    expect(sim.wetMarks.all.length).toBeGreaterThan(marks + 10)
    expect(sim.silt.at(PUDDLE.x, PUDDLE.z)).toBeGreaterThan(0.2)
    // What little flies out rises again with the rain that still stands around.
    expect(Math.abs(water() - before)).toBeLessThan(before * 0.1)
  })

  it('whoever walks through it only makes rings, and whoever runs splashes at every step', () => {
    const cross = (run: boolean) => {
      standAt({ x: PUDDLE.x - 1.6, z: PUDDLE.z + 0.2 })
      const events = session.run(run ? 0.9 : 1.6, { forward: 1, yaw: EAST, run })
      return { splashes: splashesOf(events), steps: ofType(events, 'step').filter(({ surface }) => surface === 'water') }
    }
    const [walks, runs] = [cross(false), cross(true)]
    expect(walks.steps.length).toBeGreaterThan(1)
    expect(walks.splashes).toHaveLength(0)
    expect(runs.steps.length).toBeGreaterThan(1)
    expect(runs.splashes).toHaveLength(runs.steps.length)
    for (const { strength, drops } of runs.splashes) {
      expect(strength).toBeLessThan(0.45)
      expect(drops.length).toBeGreaterThan(5)
    }
  })

  it('a jump on dry ground splashes nothing', () => {
    standAt(DRY)
    expect(jump()).toHaveLength(0)
  })

  it('whoever jumps into a deep pool splashes once, where they break the surface', () => {
    const x = -7.5
    const z = deepest(x)
    standAt({ x, z })
    const depth = sim.water.sim.depthAt(x, z)
    expect(depth).toBeGreaterThan(0.1)
    const [splash, ...more] = jump()
    expect(more).toHaveLength(0)
    expect(splash!.position.y).toBeGreaterThan(sim.ground.heightAt(x, z) + 0.08)
  })

  it('a kick sends the water ahead, and on dry ground there is none', () => {
    standAt({ x: PUDDLE.x - 0.4, z: PUDDLE.z })
    const kick = () => {
      sim.footwork.kick()
      return splashesOf(session.run(0.8, { yaw: EAST }))
    }
    const [splash, ...more] = kick()
    expect(more).toHaveLength(0)
    const ahead = splash!.drops.filter(({ landing }) => landing.x > splash!.position.x)
    expect(ahead.length).toBeGreaterThan(splash!.drops.length * 0.65)
    standAt(DRY)
    expect(kick()).toHaveLength(0)
  })
})
