import { beforeAll, describe, expect, it } from 'vitest'
import { clamp01, dot, lerp, quatFromAxis, quatFromYaw, sub, vec3 } from '../src/core/math'
import { Sitting } from '../src/game/systems/sitting'
import { Walking } from '../src/game/systems/walking'
import type { Simulation } from '../src/game/simulation'
import { FILTER, loadRapier, type PhysicsWorld } from '../src/physics/physicsWorld'
import { isAboveFlood, isDrySeat, type Wet } from '../src/player/drySeat'
import { IDLE } from '../src/player/player'
import { findSeat } from '../src/player/seats'
import type { Seat } from '../src/player/sitting'
import type { ItemKind } from '../src/world/layout'
import { zAt } from '../src/world/stream'
import { edgeScene, slab } from './edgeScene'
import { goesOn, STANDS, startSession } from './session'
import { EAST, START, walkScene } from './walkScene'

beforeAll(loadRapier)

/** Somebody who came from x = 0 and sits at x = 1, half a metre above level ground, with the boots ahead of it at x = 0.5. */
const seat = ({ high = 0.5, hangs = false } = {}): Seat =>
  ({ from: vec3(0, 0, 0), before: null, boots: vec3(0.5, hangs ? high - 0.44 : 0, 0), top: vec3(1, high, 0), yaw: Math.PI / 2, item: null, hangs, onGround: false })
/** Somebody who stands on it already, so high above the level ground, and lets the legs hang over the edge. */
const edge = (high: number): Seat => ({ ...seat({ high, hangs: true }), from: vec3(1.1, high, 0), before: vec3(0.85, high, 0) })
/** Somebody who sits down on the ground of a bank, with the boots further down it. */
const bank: Seat = { ...seat({ high: 1 }), from: vec3(0.85, 1, 0), before: vec3(0.85, 1, 0), boots: vec3(0.4, 0.8, 0), onGround: true }
/** Water that is so deep, from there on. The ground is level. */
const pool = (depth: number, from = -Infinity, carries = false): Wet => ({
  surfaceAt: (x) => (x > from ? depth : null), depthAt: (x) => (x > from ? depth : 0), carriesAt: () => carries,
})

describe('a seat and the water', () => {
  it('is one on dry ground, and with the boots in a puddle', () => {
    expect(isDrySeat(pool(0), seat())).toBe(true)
    expect(isDrySeat(pool(0.06), seat())).toBe(true)
  })

  it('is none on a log that lies out in the water, no matter whether the boots reach the ground', () => {
    expect(isDrySeat(pool(0.2), seat())).toBe(false)
    expect(isDrySeat(pool(0.45), seat({ high: 0.7 }))).toBe(false)
    expect(isDrySeat(pool(0.45), seat({ high: 0.95, hangs: true }))).toBe(false)
  })

  it('is none that hardly rises out of the water', () => {
    expect(isDrySeat(pool(0.09), seat({ high: 0.25 }))).toBe(false)
    // Not under the seat, but a hand beside it.
    expect(isDrySeat({ ...pool(0), surfaceAt: (_, z) => (z > 0.2 ? 0.4 : null) }, seat())).toBe(false)
  })

  it('is one at the bank, with the water behind it or below the boots', () => {
    expect(isDrySeat(pool(0.3, 1.2), seat({ high: 0.6 }))).toBe(true)
    const overTheEdge = { ...seat({ high: 0.75, hangs: true }), from: vec3(1.8, 0, 0) }
    expect(isDrySeat({ surfaceAt: (x) => (x < 0.8 ? 0.2 : null), depthAt: (x) => (x < 0.8 ? 0.4 : 0), carriesAt: () => false }, overTheEdge)).toBe(true)
  })

  it('is one on ice that carries, however deep the water below it is', () => {
    const onIce: Seat = { ...seat({ high: 0.9 }), from: vec3(0, 0.45, 0), boots: vec3(0.5, 0.45, 0) }
    expect(isDrySeat(pool(0.45, -Infinity, true), onIce)).toBe(true)
    expect(isDrySeat(pool(0.45), onIce)).toBe(false)
  })

  it('is one on a deck and on a trunk over the stream for whoever stands there, however deep the water below them is', () => {
    expect(isDrySeat(pool(0.8), edge(1.5))).toBe(true)
    // For somebody who comes to it through the water it is not.
    expect(isDrySeat(pool(0.8), { ...edge(1.5), before: null })).toBe(false)
  })

  it('is none for them where the water is right below it, or where the boots would hang in it', () => {
    // Here it is only below the seat, and not below the boots.
    expect(isDrySeat(pool(0.8, 0.6), edge(1.05))).toBe(true)
    expect(isDrySeat(pool(0.8, 0.6), edge(0.95))).toBe(false)
    expect(isDrySeat(pool(0.8), edge(1.08))).toBe(false)
  })

  it('is one on a bank with the boots at the water, but not with them deep in it, nor with the water right beside the hips', () => {
    const lake = (surface: number, to: number): Wet => ({ surfaceAt: (x) => (x < to ? surface : null), depthAt: (x) => (x < to ? 0.3 : 0), carriesAt: () => false })
    expect(isDrySeat(lake(0.85, 0.5), bank)).toBe(true)
    expect(isDrySeat(lake(0.95, 0.5), bank)).toBe(false)
    expect(isDrySeat(lake(0.85, 0.8), bank)).toBe(false)
  })

  it('stays one for whoever sits there until the water comes up to the knees, or to the seat', () => {
    expect(isAboveFlood(pool(0.25), seat())).toBe(true)
    expect(isAboveFlood(pool(0.4), seat())).toBe(false)
    expect(isAboveFlood(pool(0.3), seat({ high: 0.3 }))).toBe(false)
  })
})

describe('things that carry somebody', () => {
  const seatOn = (kind: ItemKind, variant: number, scale: number, up: number): { readonly seat: Seat | null; readonly mass: number } => {
    const { world, player, go } = walkScene()
    world.addLying({ id: 5, kind, variant, scale }, { position: vec3(START.x + 0.7, up, START.z), rotation: kind === 'log' ? quatFromAxis(vec3(0, 1, 0), Math.PI / 2) : quatFromYaw(0), awake: false, fast: false })
    go(0.1)
    return { seat: findSeat(world, player.feet, EAST), mass: world.items.get(5)!.mass }
  }
  it('a big log does, a thin one that somebody propped up does not', () => {
    const big = seatOn('log', 5, 1, 0.16)
    expect(big.mass).toBeGreaterThan(100)
    expect(big.seat?.item).toBe(5)
    const thin = seatOn('log', 2, 0.75, 0.3)
    expect(thin.mass).toBeLessThan(20)
    expect(thin.seat).toBeNull()
  })

  it('nobody sits on a stone that is no higher than a boot, not even whoever stands on it', () => {
    const step = (high: number) => (world: PhysicsWorld): void =>
      world.addRuins([{ center: vec3(START.x + 0.95, high / 2, START.z), half: vec3(0.4, high / 2, 2), rotation: quatFromYaw(0), material: 'stone', part: 'wall' }])
    const on = (high: number) => { const { world, player } = walkScene({ build: step(high) }); return findSeat(world, player.feet, EAST) }
    expect(on(0.26)).toBeNull()
    expect(on(0.36)).not.toBeNull()
    const over = (high: number) => edgeScene({ build: slab(0.35, high), at: high }).find()
    expect(over(0.26)).toBeNull()
    expect(over(0.36)).not.toBeNull()
  })

  it('a seat that does not suit is passed over for the next one', () => {
    const lay = (away: number, top: number) => (world: PhysicsWorld): void => world.addCapsule(vec3(START.x + away, top - 0.18, START.z - 2), vec3(START.x + away, top - 0.18, START.z + 2), 0.18, { type: 'wood' })
    const { world, player } = walkScene({ build: (into) => { lay(0.7, 0.45)(into); lay(-0.55, 0.45)(into) } })
    const ahead = findSeat(world, player.feet, EAST)!
    expect(ahead.top.x).toBeGreaterThan(START.x)
    expect(findSeat(world, player.feet, EAST, undefined, { suits: ({ top }) => top.x < START.x })!.top.x).toBeLessThan(START.x)
  })
})

describe('in the forest', () => {
  let sim: Simulation
  beforeAll(async () => { ({ sim } = await startSession({ season: 'autumn', weather: 'clear' })) }, 120_000)
  /** Whether somebody who looks this way is told of a seat. */
  const isOffered = (yaw: number): boolean => {
    goesOn(sim, [Walking, Sitting], 0.12, { ...STANDS, intent: { ...IDLE, yaw } })
    return sim.get(Sitting).canSit
  }

  it('nobody is offered a seat on the trunks that lie in the ponds', () => {
    const water = sim.water.sim
    // The pond below the footbridge, and the upper end of that of the beavers.
    for (const middle of [130, -237]) {
      sim.teleport(middle, zAt(middle, 0))
      let [places, seats, offered] = [0, 0, 0]
      for (let x = middle - 3; x < middle + 3; x += 0.9) for (let distance = -6; distance < 6; distance += 0.6) {
        const z = zAt(x, distance)
        if (water.depthAt(x, z) < 0.3) continue
        sim.player.teleport(x, z)
        places++
        for (const yaw of [0, 1.6, 3.1, 4.7]) {
          if (!findSeat(sim.physics, sim.player.feet, yaw, sim.footwork.carrying)) continue
          seats++
          if (isOffered(yaw)) offered++
        }
      }
      expect(places, `${middle}`).toBeGreaterThan(10)
      expect(seats, `${middle}`).toBeGreaterThan(0)
      expect(offered, `${middle}`).toBe(0)
    }
  })

  it('whoever stands on the trunk over the pond of the beavers is offered one there, but not where their boots would hang in the water', () => {
    const water = sim.water.sim
    const middle = -238.5
    /** The trunk slopes down into the pond. Boots hang 44 cm below the seat, with no more than 10 cm of them in the water. */
    const dry = 0.34
    sim.teleport(middle, zAt(middle, 0))
    const offers: { readonly above: number; readonly isOne: boolean }[] = []
    for (let x = middle - 3; x < middle + 3; x += 0.12) for (let distance = -6; distance < 6; distance += 0.12) {
      const z = zAt(x, distance)
      const [surface, bark] = [water.surfaceAt(x, z), sim.physics.castRay(vec3(x, sim.ground.heightAt(x, z) + 2, z), vec3(0, -1, 0), 2, FILTER.boots)]
      if (surface === null || water.depthAt(x, z) < 0.3 || !bark?.segment || bark.segment.radius < 0.1) continue
      // On top of the trunk, also for somebody who stands a little beside that.
      const { a, b, radius } = bark.segment
      const above = lerp(a.y, b.y, clamp01(dot(sub(bark.point, a), sub(b, a)) / dot(sub(b, a), sub(b, a)))) + radius - surface
      if (Math.abs(above - dry) < 0.01) continue
      sim.player.resume(bark.point, false)
      offers.push({ above, isOne: Array.from({ length: 8 }, (_, n) => (n * Math.PI) / 4).some(isOffered) })
    }
    for (const { above, isOne } of offers) expect(isOne, `${above.toFixed(2)} m above the water`).toBe(above > dry)
    expect(offers.filter(({ isOne }) => isOne).length).toBeGreaterThan(20)
    expect(offers.filter(({ isOne }) => !isOne).length).toBeGreaterThan(2)
  })
})
