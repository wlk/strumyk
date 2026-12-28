import { beforeAll, describe, expect, it } from 'vitest'
import { loadRapier, PhysicsWorld, STEP } from '../src/physics/physicsWorld'
import { applyWater, type WaterField } from '../src/physics/buoyancy'
import { Ground } from '../src/world/ground'
import { LOG_SIZES } from '../src/world/kinds'
import { zAt } from '../src/world/stream'
import { terrainHeight } from '../src/world/terrain'
import { addEditableGround } from './streamScene'

beforeAll(loadRapier)

const flat = () => {
  const world = new PhysicsWorld()
  world.addGround(() => 0, { minX: -10, maxX: 10, minZ: -10, maxZ: 10 }, 0.5)
  return world
}
const run = (world: PhysicsWorld, seconds: number, each?: () => void) => {
  for (let t = 0; t < seconds; t += STEP) { each?.(); world.step() }
}
const level = { x: 0, y: 0, z: 0, w: 1 }

describe('changing ground', () => {
  it('leaves resting things alone, but lifts what is really covered with soil', () => {
    const world = new PhysicsWorld()
    const ground = new Ground({ minX: 50, maxX: 66 })
    addEditableGround(world, ground)
    const [x, z] = [58, zAt(58, -5)]
    const stick = world.addItem({ id: 1, kind: 'stick', variant: 0, scale: 1 }, { x, y: ground.heightAt(x, z) + 0.1, z }, level)
    run(world, 3)
    const before = stick.body.translation()
    ground.heap(x + 0.9, z, 0.002)
    expect(stick.body.translation().y).toBeCloseTo(before.y, 5)
    for (let n = 0; n < 5; n++) ground.heap(before.x, before.z, 0.02)
    run(world, 1)
    const after = stick.body.translation()
    expect(after.y).toBeGreaterThan(ground.heightAt(after.x, after.z) - 0.03)
  })
})

describe('ground collider', () => {
  it('matches the terrain function (axes and order are right)', () => {
    const world = new PhysicsWorld()
    world.addGround(terrainHeight, { minX: 0, maxX: 40, minZ: -20, maxZ: 20 }, 0.2)
    world.step()
    // Off the grid lines: Rapier misses vertical rays that run exactly along a cell edge.
    for (const [x, z] of [[5.03, -9.07], [12.23, 6.41], [30.61, -3.23], [22.05, 11.02]] as const) {
      const hit = world.castRay({ x, y: 40, z }, { x: 0, y: -1, z: 0 }, 80)
      expect(hit?.owner.type).toBe('ground')
      expect(40 - hit!.distance).toBeCloseTo(terrainHeight(x, z), 1)
    }
  })
})

describe('impacts', () => {
  it('are reported with the speed that was lost', () => {
    const world = flat()
    world.addItem({ id: 1, kind: 'rock', variant: 0, scale: 0.7 }, { x: 0, y: 2, z: 0 }, level)
    const strengths: number[] = []
    run(world, 1, () => strengths.push(...world.takeImpacts().map((hit) => hit.strength)))
    // Two metres of free fall end at 6 m/s, and the stone bounces a little.
    expect(Math.max(...strengths)).toBeGreaterThan(4)
    expect(Math.max(...strengths)).toBeLessThan(10)
  })

  it('do not come from things that are stuck, however hard they are squeezed', () => {
    const world = flat()
    for (const x of [-0.12, 0.12]) world.addCapsule({ x, y: 0.1, z: -1 }, { x, y: 0.1, z: 1 }, 0.1, { type: 'wood' })
    world.addItem({ id: 1, kind: 'rock', variant: 0, scale: 0.7 }, { x: 0, y: 0.12, z: 0 }, level)
    world.addItem({ id: 2, kind: 'branch', variant: 1, scale: 1 }, { x: 0, y: 0.1, z: 0.3 }, level)
    run(world, 2)
    world.takeImpacts()
    const strengths: number[] = []
    run(world, 2, () => strengths.push(...world.takeImpacts().map((hit) => hit.strength)))
    expect(Math.max(0, ...strengths)).toBeLessThan(0.5)
  })
})

describe('throwing', () => {
  it.each(['rock', 'stick'] as const)('a fast %s bounces off a trunk and never passes through', (kind) => {
    const world = flat()
    world.addCapsule({ x: 3, y: -0.5, z: 0 }, { x: 3, y: 5, z: 0 }, 0.2, { type: 'tree', id: 4 })
    const item = world.addItem({ id: 1, kind, variant: 0, scale: 0.7 }, { x: 0, y: 1.5, z: 0 }, level)
    item.body.setLinvel({ x: 16, y: 1, z: 0 }, true)
    let farthest = 0
    let rebound = 0
    const struck: number[] = []
    run(world, 1.5, () => {
      farthest = Math.max(farthest, item.body.translation().x)
      rebound = Math.min(rebound, item.body.linvel().x)
      for (const hit of world.takeImpacts()) if (hit.other.type === 'tree') struck.push(hit.other.id)
    })
    expect(farthest).toBeLessThan(3)
    expect(rebound).toBeLessThan(-1.5)
    expect(struck).toContain(4)
  })
})

describe('the weight of wood', () => {
  it('a log weighs what its wood weighs, a short thick piece as well as a long pole', () => {
    const world = flat()
    for (const [variant, [length, thick, thin]] of LOG_SIZES.entries()) {
      const log = world.addItem({ id: variant, kind: 'log', variant, scale: 1 }, { x: 0, y: 1 + variant, z: 0 }, level)
      const wood = (Math.PI * length * (thick * thick + thick * thin + thin * thin)) / 3
      // Wood that has lain in the wet forest: kilograms in a cubic metre.
      expect(log.mass / wood, `log ${variant}`).toBeGreaterThan(740)
      expect(log.mass / wood, `log ${variant}`).toBeLessThan(860)
    }
  })

  it('grows with the size of the thing in all three directions', () => {
    const world = flat()
    const [small, big] = [1, 2].map((scale) => world.addItem({ id: scale, kind: 'log', variant: 2, scale }, { x: 0, y: scale * 2, z: 0 }, level))
    expect(big!.mass / small!.mass).toBeCloseTo(8, 3)
  })
})

describe('water on bodies', () => {
  const pool = (speed: number): WaterField => ({ surfaceAt: () => 0.6, velocityAt: () => ({ x: speed, z: 0 }) })

  it('every log floats with a part of it above the water, also a short piece of a thick trunk', () => {
    const world = flat()
    const logs = [7, 9, 8, 4].map((variant, n) => world.addItem({ id: variant, kind: 'log', variant, scale: 1 }, { x: 0, y: 0.8, z: n * 2 - 3 }, level))
    run(world, 6, () => { applyWater(logs, pool(0), STEP) })
    for (const log of logs) {
      const thick = LOG_SIZES[log.variant]![1]
      expect(log.body.translation().y, `log ${log.variant}`).toBeGreaterThan(0.6 - thick * 0.8)
      expect(log.body.translation().y, `log ${log.variant}`).toBeLessThan(0.6)
    }
  })

  it('sticks float and drift with the stream, rocks sink', () => {
    const world = flat()
    const stick = world.addItem({ id: 1, kind: 'stick', variant: 0, scale: 1 }, { x: 0, y: 0.8, z: 0 }, level)
    const rock = world.addItem({ id: 2, kind: 'rock', variant: 0, scale: 1 }, { x: 0, y: 0.8, z: 3 }, level)
    run(world, 6, () => { applyWater([stick, rock], pool(0.4), STEP) })
    expect(stick.body.translation().y).toBeGreaterThan(0.54)
    expect(stick.body.translation().y).toBeLessThan(0.68)
    expect(stick.body.translation().x).toBeGreaterThan(1)
    expect(stick.body.linvel().x).toBeLessThan(0.45)
    expect(rock.body.translation().y).toBeLessThan(0.2)
  })

  it('drag never overshoots the flow, even on the lightest stick', () => {
    const world = flat()
    const stick = world.addItem({ id: 1, kind: 'stick', variant: 2, scale: 0.75 }, { x: 0, y: 0.6, z: 0 }, level)
    let fastest = 0
    run(world, 2, () => { applyWater([stick], pool(2.5), STEP); fastest = Math.max(fastest, stick.body.linvel().x) })
    expect(fastest).toBeLessThan(2.8)
  })
})
