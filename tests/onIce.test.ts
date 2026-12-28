import { beforeAll, describe, expect, it } from 'vitest'
import type { GameEvent, Simulation } from '../src/game/simulation'
import { STEP } from '../src/physics/physicsWorld'
import { ONTO_ICE } from '../src/player/player'
import { SIDES } from '../src/player/skeleton'
import { CARRIES, THROUGH, WEIGHT } from '../src/sim/iceSheet'
import { zAt } from '../src/world/stream'
import { drawnPlayer } from './drawnPlayer'
import { ofType, startSession, type Session } from './session'

let sim: Simulation
let run: Session['run']
let iceNear: Session['iceNear']

/** `strength`: what the weakest of the ice around it takes. */
interface Spot { readonly x: number; readonly z: number; readonly depth: number; readonly strength: number }
/** Ice on the stream that is whole for a boot's length around, with this much water below it. */
const frozenSpots = (deep: (depth: number) => boolean): readonly Spot[] => {
  const { ice, water } = sim
  const spots: Spot[] = []
  for (let x = 56; x < 100; x += 0.25) for (let d = -1.6; d <= 1.6; d += 0.1) {
    const z = zAt(x, d)
    const around = [[0, 0], [0.4, 0], [-0.4, 0], [0, 0.4], [0, -0.4]] as const
    if (!around.every(([dx, dz]) => ice.coverAt(x + dx, z + dz) > 0.9 && deep(water.sim.depthAt(x + dx, z + dz)))) continue
    spots.push({ x, z, depth: water.sim.depthAt(x, z), strength: Math.min(...around.map(([dx, dz]) => ice.strengthAt(x + dx, z + dz))) })
  }
  return spots
}
const surfaceAt = ({ x, z }: { readonly x: number; readonly z: number }): number => sim.water.sim.surfaceAt(x, z)!
/** How far the feet are above the water, metres: about nothing on the ice, less than that in it. */
const overWater = (): number => sim.player.feet.y - surfaceAt(sim.player.feet)
/** The stream of a test is no deeper than a boot is high. Deep enough to tell wet feet from dry ones, metres. */
const WET = 0.035
/** Water that comes out where the walker is. Things fall into the stream on their own, somewhere else. */
const splashesNear = (events: readonly GameEvent[]) =>
  ofType(events, 'splash').filter(({ position }) => Math.hypot(position.x - sim.player.feet.x, position.z - sim.player.feet.z) < 2.5)
/** Walks on the spot: a few steps to and fro. */
const pace = (seconds: number, yaw = Math.PI / 2) => {
  const events: GameEvent[] = []
  for (let t = 0; t < seconds; t += 0.4) events.push(...run(0.4, { forward: Math.floor(t / 0.4) % 2 === 0 ? 1 : -1, yaw }))
  return events
}

describe('on the ice of a winter with snow', () => {
  let thick: Spot
  beforeAll(async () => {
    ({ sim, run, iceNear } = await startSession({ season: 'winter', weather: 'snow' }))
    run(0.2)
    thick = frozenSpots((depth) => depth > WET).toSorted((a, b) => b.strength - a.strength)[0]!
  }, 60_000)

  it('carries a walker: the feet stay on top of it, dry, and it is heard as ice', () => {
    expect(thick.strength).toBeGreaterThan(WEIGHT.step / 0.12)
    sim.player.teleport(thick.x, thick.z)
    run(0.3)
    expect(sim.player.standsOnIce).toBe(true)
    expect(overWater()).toBeCloseTo(0.02, 2)
    const events = pace(4)
    expect(sim.player.standsOnIce).toBe(true)
    expect(overWater()).toBeCloseTo(0.02, 2)
    const steps = ofType(events, 'step')
    expect(steps.length).toBeGreaterThan(5)
    expect(new Set(steps.map(({ surface }) => surface))).toEqual(new Set(['ice']))
    // It holds: nothing cracks, and no water comes out.
    expect(iceNear(events)).toEqual([])
    expect(splashesNear(events)).toEqual([])
    expect(sim.ice.coverAt(sim.player.feet.x, sim.player.feet.z)).toBeGreaterThan(0.9)
  })

  it('lets them jump on it, and come down on it again', () => {
    sim.player.teleport(thick.x, thick.z)
    run(0.3)
    run(STEP, { jump: true })
    let highest = -Infinity
    for (let t = 0; t < 1.2; t += STEP) { run(STEP); highest = Math.max(highest, overWater()) }
    expect(highest).toBeGreaterThan(0.3)
    expect(sim.player.standsOnIce).toBe(true)
    expect(overWater()).toBeCloseTo(0.02, 2)
  })

  it('has to be broken on purpose: kicks open it, and whoever walks on goes down into the water there', () => {
    const [yaw, pitch] = [Math.PI / 2, -0.9]
    sim.player.teleport(thick.x, thick.z)
    run(0.3, { yaw }, pitch)
    const target = sim.footwork.kickTarget()
    expect(target?.type).toBe('ice')
    const { x, z } = target!.position
    const events: GameEvent[] = []
    let kicks = 0
    for (; kicks < 12 && sim.ice.coverAt(x, z) > CARRIES.still; kicks++) { sim.footwork.kick(); events.push(...run(0.8, { yaw }, pitch)) }
    expect(kicks).toBeGreaterThan(1)
    expect(kicks).toBeLessThanOrEqual(6)
    // The ice under the walker is as it was.
    expect(sim.player.standsOnIce).toBe(true)
    const blows = iceNear(events)
    expect(blows).toHaveLength(kicks)
    // The first kick only cracks it, the last one brings the water out.
    expect(blows[0]).toMatchObject({ opened: false })
    expect(blows[0]!.strength).toBeGreaterThan(0.3)
    expect(blows.some(({ opened }) => opened)).toBe(true)
    expect(splashesNear(events).length).toBeGreaterThan(0)
    const onward: GameEvent[] = []
    for (let t = 0; t < 3 && sim.player.standsOnIce; t += STEP) onward.push(...run(STEP, { forward: 1, yaw }, pitch))
    expect(sim.player.standsOnIce).toBe(false)
    run(0.3, { yaw }, pitch)
    expect(overWater()).toBeLessThan(0)
    // Through the hole and up onto the ice behind it: the water is shallow.
    onward.push(...run(1.5, { forward: 1, yaw }, pitch))
    expect(ofType(onward, 'step').map(({ surface }) => surface)).toContain('water')
    expect(sim.player.standsOnIce).toBe(true)
  })

  it('is stepped onto again out of a hole in shallow water', () => {
    const spot = frozenSpots((depth) => depth > WET).toSorted((a, b) => b.strength - a.strength)[1]!
    // A hole to stand in, and whole ice around it.
    sim.ice.strike(spot.x, spot.z, 0.3, THROUGH)
    sim.player.teleport(spot.x, spot.z)
    run(0.3)
    expect(sim.player.standsOnIce).toBe(false)
    expect(overWater()).toBeLessThan(0)
    for (let t = 0; t < 3 && !sim.player.standsOnIce; t += STEP) run(STEP, { forward: 1, yaw: Math.PI / 2 })
    expect(sim.player.standsOnIce).toBe(true)
    expect(overWater()).toBeCloseTo(0.02, 2)
  })
})

describe('a deep pool under the ice', () => {
  /** Half as wide as the pit that is dug into the bed, metres. */
  const PIT = 0.75
  let pool: Spot
  let level: number

  beforeAll(async () => {
    ({ sim, run, iceNear } = await startSession({ season: 'winter', weather: 'snow' }))
    run(0.2)
    pool = frozenSpots((depth) => depth > WET).toSorted((a, b) => b.strength - a.strength)[0]!
    level = surfaceAt(pool)
    // Knee-deep: water that is deeper than that stays open in the middle.
    for (let n = 0; n < 2; n++) for (let dx = -PIT; dx <= PIT; dx += 0.25) for (let dz = -PIT; dz <= PIT; dz += 0.25) sim.ground.dig(pool.x + dx, pool.z + dz)
    run(0.2)
    // The stream would need minutes to fill it.
    const { sim: water } = sim.water
    for (let dx = -PIT - 0.5; dx <= PIT + 0.5; dx += water.cell) for (let dz = -PIT - 0.5; dz <= PIT + 0.5; dz += water.cell) {
      const c = water.indexAt(pool.x + dx, pool.z + dz)
      if (c >= 0) water.depth[c] = Math.max(water.depth[c]!, level - water.bed[c]!)
    }
    run(1.5)
  }, 180_000)

  it('freezes over, and carries whoever walks out onto it', () => {
    expect(sim.water.sim.depthAt(pool.x, pool.z)).toBeGreaterThan(ONTO_ICE + 0.1)
    expect(sim.ice.coverAt(pool.x, pool.z)).toBeGreaterThan(0.9)
    sim.player.teleport(pool.x, pool.z)
    run(0.3)
    expect(sim.player.standsOnIce).toBe(true)
    expect(overWater()).toBeCloseTo(0.02, 2)
    pace(2)
    expect(sim.player.standsOnIce).toBe(true)
  })

  it('the boots that are drawn stand on the ice, not on the bed below it', () => {
    const [yaw, pitch] = [Math.PI / 2, -0.6]
    sim.player.teleport(pool.x, pool.z)
    run(0.3, { yaw }, pitch)
    const drawn = drawnPlayer(sim)
    let lowest = Infinity
    for (let t = 0; t < 1.2; t += STEP) {
      run(STEP, { yaw, forward: t < 0.6 ? 1 : -1 }, pitch)
      const pose = drawn(yaw, pitch)
      for (const side of SIDES) lowest = Math.min(lowest, pose.get(`${side}:foot`)!.position.y - surfaceAt(sim.player.feet))
    }
    expect(sim.player.standsOnIce).toBe(true)
    // An ankle is a hand's width above the sole. Legs that look for the bed below the ice stretch until the boots are in it.
    expect(lowest).toBeGreaterThan(0.05)
  })

  it('whoever steps up onto it out of the shallow water beside it leaves it whole', () => {
    // A hole to stand in where the bed is as it was, with the rim of the pool a step ahead.
    const beside = { x: pool.x + PIT + 0.4, z: pool.z }
    sim.ice.strike(beside.x + 0.15, beside.z, 0.3, THROUGH)
    sim.player.teleport(beside.x, beside.z)
    run(0.3, { yaw: Math.PI / 2 })
    expect(sim.player.standsOnIce).toBe(false)
    expect(overWater()).toBeLessThan(0)
    const events = run(0.6, { yaw: Math.PI / 2, forward: 1 })
    expect(sim.player.standsOnIce).toBe(true)
    expect(Math.abs(sim.player.feet.x - pool.x)).toBeLessThan(PIT)
    expect(iceNear(events).filter(({ opened }) => opened)).toEqual([])
    expect(sim.ice.coverAt(pool.x, pool.z)).toBeGreaterThan(0.9)
  })

  it('whoever stands in it up to the knees does not step up: the legs push the ice apart', () => {
    sim.ice.strike(pool.x, pool.z, 0.3, THROUGH)
    sim.player.teleport(pool.x, pool.z)
    run(0.4)
    expect(sim.player.standsOnIce).toBe(false)
    expect(overWater()).toBeLessThan(-ONTO_ICE)
    const events: GameEvent[] = []
    let waded = 0
    for (let t = 0; t < 1.5; t += STEP) {
      const { x, z } = sim.player.feet
      const deep = sim.water.sim.depthAt(x, z) > ONTO_ICE + 0.05
      events.push(...run(STEP, { forward: 1, yaw: Math.PI / 2 }))
      if (!deep) break
      expect(sim.player.standsOnIce).toBe(false)
      waded = Math.hypot(sim.player.feet.x - pool.x, sim.player.feet.z - pool.z)
    }
    // Further than the hole was wide.
    expect(waded).toBeGreaterThan(0.4)
    expect(iceNear(events).some(({ opened }) => opened)).toBe(true)
    expect(sim.ice.coverAt(sim.player.feet.x, sim.player.feet.z)).toBeLessThan(CARRIES.still)
  })
})

describe('on the ice of a clear winter day', () => {
  beforeAll(async () => {
    ({ sim, run, iceNear } = await startSession({ season: 'winter', weather: 'clear' }))
    run(0.2)
  }, 60_000)

  it('is thin: it cracks under the steps of a walker, and soon gives way', () => {
    const thin = frozenSpots((depth) => depth > WET).toSorted((a, b) => b.strength - a.strength)[0]!
    // Even the best of it is too thin for a walker.
    expect(thin.strength).toBeLessThan(WEIGHT.step / 0.12)
    sim.player.teleport(thin.x, thin.z)
    run(0.3)
    expect(sim.player.standsOnIce).toBe(true)
    const events: GameEvent[] = []
    let seconds = 0
    // Whoever slides on out of a hole stands on the ice beside it for a moment, until that breaks as well.
    for (; seconds < 12 && sim.player.standsOnIce; seconds += 0.9) events.push(...pace(0.4), ...run(0.5))
    expect(seconds).toBeLessThan(12)
    expect(overWater()).toBeLessThan(0)
    expect(sim.ice.coverAt(sim.player.feet.x, sim.player.feet.z)).toBeLessThan(CARRIES.onto)
    const cracks = iceNear(events)
    // It cracked before it broke, and more quietly than under a kick.
    expect(cracks.length).toBeGreaterThan(1)
    expect(cracks[0]).toMatchObject({ opened: false })
    expect(cracks[0]!.strength).toBeLessThan(0.2)
    expect(Math.max(...cracks.map(({ strength }) => strength))).toBeLessThanOrEqual(0.35)
    expect(cracks.some(({ opened }) => opened)).toBe(true)
    expect(ofType(events, 'step').some(({ surface }) => surface === 'ice')).toBe(true)
    expect(splashesNear(events).length).toBeGreaterThan(0)
  })
})
