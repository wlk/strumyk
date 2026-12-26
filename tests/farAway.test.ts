import { beforeAll, describe, expect, it, vi } from 'vitest'
import { quatFromYaw, vec3 } from '../src/core/math'
import { loadRapier, PhysicsWorld, STEP } from '../src/physics/physicsWorld'
import { SnowCaps } from '../src/sim/snowCaps'
import { FAR } from '../src/sim/waterSim'
import { centerZ, zAt } from '../src/world/stream'
import { INFLOW, LEVEL, pileRocks, streamScene } from './streamScene'

beforeAll(loadRapier)

const [FROM, TO] = [28, 140]
const DAM = 38
const AWAY = 130

/** The scene with somebody who can walk away from the dam. */
const scene = () => {
  const all = streamScene(FROM, TO, 5)
  const stay = (x: number, seconds: number, inflow = INFLOW) => {
    all.world.gather(x)
    all.water.focusOn(x)
    for (let t = 0; t < seconds; t += STEP) {
      all.world.step()
      all.water.update(all.world.nearby, STEP, inflow)
    }
  }
  return { ...all, stay }
}

describe('while the player is far away', () => {
  it('a dam of rocks stays as tight as it was', () => {
    const { world, water, stay } = scene()
    pileRocks(world, DAM)
    stay(DAM, 25)
    const tightness = () => {
      const [i, k] = [water.sim.columnAt(DAM), water.sim.rowAt(centerZ(DAM))]
      let sum = 0
      for (let di = -3; di <= 3; di++) for (let dk = -6; dk <= 6; dk++) {
        const slot = water.sim.blockage.slotOf[(i + di) * water.sim.nz + k + dk]!
        if (slot >= 0) sum += 1 - water.sim.blockage.openHeight(slot, 0.25) / 0.25
      }
      return sum
    }
    const before = tightness()
    expect(before).toBeGreaterThan(5)
    stay(AWAY, 3)
    stay(DAM, 1)
    expect(tightness()).toBeGreaterThan(before * 0.995)
  })

  it('soil is not washed away by water that stands still', () => {
    const { ground, water, stay } = scene()
    for (let d = -1.4; d <= 1.4; d += 0.2) ground.heap(DAM, zAt(DAM, d), 0.006)
    stay(DAM, 8, INFLOW * 4)
    const wash = () => { for (let n = 0; n < 40; n++) ground.wash(0.5, water.current) }
    const soil = () => [-1, -0.5, 0, 0.5, 1].reduce((sum, d) => sum + ground.changeAt(DAM, zAt(DAM, d)), 0)
    stay(AWAY, 1, INFLOW * 4)
    const before = soil()
    wash()
    expect(soil()).toBe(before)
    stay(DAM, 1, INFLOW * 4)
    wash()
    expect(soil()).toBeLessThan(before)
  })

  it('a new flow reaches water there when the player comes back', () => {
    const { water, stay } = scene()
    stay(DAM, 1)
    const depth = (x: number) => water.sim.depthAt(x, centerZ(x))
    const [before, far] = [depth(DAM), depth(AWAY)]
    for (let share = 1; share <= 3; share += 0.1) stay(AWAY, 0.1, INFLOW * share)
    expect(depth(AWAY)).toBeGreaterThan(far * 1.2)
    stay(DAM, 0.1, INFLOW * 3)
    expect(depth(DAM)).toBeGreaterThan(before * 1.3)
  })

  it('a change of the flow only touches the water that moves', () => {
    const { water } = streamScene(-150, 150, 0)
    const { sim } = water
    water.focusOn(0)
    const spy = vi.spyOn(sim, 'scaleFlow')
    water.follow(INFLOW * 2)
    expect(spy).toHaveBeenCalledTimes(1)
    const [first, last] = spy.mock.calls[0]!
    for (let i = 0; i < sim.nx; i++) if (sim.isMoving(i)) expect(i >= first && i <= last, `column ${i}`).toBe(true)
    expect((last - first) * sim.cell).toBeLessThan((FAR.last + 12) * 2)
  })

  it('snow that falls there lies on the things as well', () => {
    const world = new PhysicsWorld()
    world.addGround(() => 0, { minX: -5, maxX: 5, minZ: -5, maxZ: 5 }, 0.5)
    const rock = world.addItem({ id: 1, kind: 'rock', variant: 0, scale: 1 }, vec3(0, 0.2, 0), LEVEL)
    for (let t = 0; t < 4; t += STEP) world.step()
    rock.body.sleep()
    const caps = new SnowCaps()
    const pass = (cover: number, items: readonly (typeof rock)[]) => caps.update(items, new Map(), { snowCover: cover, snowRate: 0 }, 0.2)
    pass(0, [rock])
    expect(caps.of(1)!.amount).toBe(0)
    pass(0.4, [])
    pass(0.8, [])
    pass(0.8, [rock])
    expect(caps.of(1)!.amount).toBeCloseTo(0.8, 5)
  })
})

describe('things taken from the backpack', () => {
  it('count as near at once, even far from where they were put in', () => {
    const world = new PhysicsWorld()
    const rock = world.addItem({ id: 1, kind: 'rock', variant: 0, scale: 1 }, vec3(0, 0, 0), quatFromYaw(0))
    world.setStored(rock, true)
    world.gather(300)
    expect([...world.nearby]).toEqual([])
    world.setStored(rock, false)
    expect([...world.nearby]).toEqual([rock])
    world.setStored(rock, false)
    expect([...world.nearby]).toHaveLength(1)
  })
})
