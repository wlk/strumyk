import { beforeAll, describe, expect, it } from 'vitest'
import { levelDistance } from '../src/core/math'
import type { Simulation } from '../src/game/simulation'
import { Walking } from '../src/game/systems/walking'
import { STEP } from '../src/physics/physicsWorld'
import { IDLE, SPEED, type MoveIntent } from '../src/player/player'
import { wadingPace } from '../src/player/wading'
import { MIRES, mireAt, softBed } from '../src/world/mires'
import { extentOf } from '../src/world/places'
import { halfWidth, pondWeight, zAt } from '../src/world/stream'
import { startSession } from './session'

/** Well inside the lake, metres along the stream. */
const LAKE = extentOf('lake')[0] + 12
const DEPTHS = [0.04, 0.1, 0.2, 0.35, 0.5, 0.8]

describe('water around the legs', () => {
  it('does not slow anybody down on dry ground, and more and more the deeper it is', () => {
    expect(wadingPace(0, 0)).toBe(1)
    expect(wadingPace(0, 1)).toBe(1)
    for (const soft of [0, 1]) {
      const paces = [0, ...DEPTHS].map((depth) => wadingPace(depth, soft))
      expect(paces.slice(1).every((pace, n) => pace < paces[n]! || (soft === 0 && n === 0))).toBe(true)
      expect(Math.min(...paces)).toBeGreaterThan(0.1)
    }
  })

  it('holds much more where the bed is soft', () => {
    for (const depth of DEPTHS) expect(wadingPace(depth, 1), `${depth}`).toBeLessThan(wadingPace(depth, 0) * 0.8)
    // Up to the ankles in a puddle nobody walks any more as they did before, and up to the knees they hardly get on.
    expect(wadingPace(0.06, 1)).toBeLessThan(0.7)
    expect(wadingPace(0.45, 1)).toBeLessThan(0.3)
  })

  it('knows soft beds: ponds, the lake and deep mud, but not the gravel of the ravine', () => {
    for (const { x, side, from } of MIRES) {
      const z = zAt(x, side * (halfWidth(x) + from + 0.4))
      expect(softBed(x, z), `${x}`).toBeGreaterThanOrEqual(mireAt(x, z))
    }
    expect(softBed(LAKE, zAt(LAKE, 0))).toBeGreaterThan(0.8)
    expect(softBed(0, zAt(0, 0))).toBe(0)
    // A puddle in the forest, or a bank that somebody has flooded.
    expect(softBed(0, zAt(0, 6))).toBe(1)
  })
})

describe('somebody who walks through the lake', () => {
  let sim: Simulation
  beforeAll(async () => { ({ sim } = await startSession({})) }, 60_000)

  /** Speed after some seconds of walking across the water, and the depth there. */
  const wades = (x: number, wish: Partial<MoveIntent>, seconds = 2): { readonly speed: number; readonly depth: number; readonly first: number } => {
    sim.teleport(x, zAt(x, 0))
    for (let t = 0; t < 1; t += STEP) sim.step(IDLE, 0)
    const places = [sim.player.feet]
    for (let t = 0; t < seconds; t += STEP) {
      sim.step({ ...IDLE, forward: 1, yaw: Math.PI / 2, ...wish }, 0)
      places.push(sim.player.feet)
    }
    const speedAt = (n: number): number => Math.hypot(places[n]!.x - places[n - 6]!.x, places[n]!.z - places[n - 6]!.z) / (6 * STEP)
    return { speed: speedAt(places.length - 1), first: speedAt(12), depth: sim.get(Walking).waterDepth }
  }

  it('hardly gets on, and does not get away by running either', () => {
    expect(pondWeight(LAKE)).toBeGreaterThan(0.8)
    const [walks, runs] = [wades(LAKE, {}), wades(LAKE, { run: true })]
    expect(walks.depth).toBeGreaterThan(0.25)
    expect(walks.speed).toBeLessThan(SPEED.walk * 0.4)
    expect(walks.speed).toBeGreaterThan(0.25)
    expect(runs.speed).toBeLessThan(SPEED.walk * 0.8)
    expect(runs.speed).toBeGreaterThan(walks.speed * 1.3)
  })

  it('gets through no faster by hopping: what holds the boots at the jump is felt until they come down again', () => {
    const lies = zAt(LAKE, 0)
    const crosses = (jump: boolean): number => {
      sim.teleport(LAKE, lies)
      for (let t = 0; t < 1; t += STEP) sim.step(IDLE, 0)
      const { x, z } = sim.player.feet
      for (let t = 0; t < 4; t += STEP) sim.step({ ...IDLE, forward: 1, yaw: Math.PI / 2, jump }, 0)
      return Math.hypot(sim.player.feet.x - x, sim.player.feet.z - z)
    }
    expect(crosses(true)).toBeLessThan(crosses(false) * 1.15)
  })

  it('gets out again wherever the shore can be climbed with dry boots', () => {
    // At these places somebody who was slowed down stood still for ever: they slid back as fast as they got on.
    for (const [x, distance, yaw] of [[638, 2.8, Math.PI / 2], [630, 2.3, 0]] as const) {
      sim.teleport(x, zAt(x, distance))
      for (let t = 0; t < 1; t += STEP) sim.step(IDLE, 0)
      const from = sim.player.feet
      for (let t = 0; t < 7; t += STEP) sim.step({ ...IDLE, forward: 1, yaw }, 0)
      expect(levelDistance(sim.player.feet, from), `${x}`).toBeGreaterThan(1.8)
    }
  })

  it('gets going slowly, because the boots stick', () => {
    const { first, speed } = wades(LAKE, {})
    expect(first).toBeLessThan(speed * 0.75)
  })

  it('still walks through the shallow stream over gravel about as fast as before', () => {
    const { depth, speed } = wades(-4, {})
    expect(depth).toBeLessThan(0.3)
    expect(speed).toBeGreaterThan(SPEED.walk * 0.55)
  })
})
