import { beforeAll, describe, expect, it } from 'vitest'
import { normalize, sub, vec3, type Vec3 } from '../src/core/math'
import { loadRapier, PhysicsWorld } from '../src/physics/physicsWorld'
import { findHeapSpot, HEAP } from '../src/player/heapSpot'

beforeAll(loadRapier)

const EYE = vec3(0, 1.65, 0)
const FLAT = (): number => 0
const worldWith = (height: (x: number, z: number) => number = FLAT): PhysicsWorld => {
  const world = new PhysicsWorld()
  world.addGround(height, { minX: -12, maxX: 12, minZ: -12, maxZ: 12 }, 0.25)
  return world
}
const find = (world: PhysicsWorld, at: Vec3, allows: (x: number, z: number) => boolean = () => true): Vec3 | null => {
  // The engine finds only what was there in its last step.
  world.step()
  return findHeapSpot(world, { eye: EYE, direction: normalize(sub(at, EYE)) }, allows)
}
const far = (a: Vec3, b: Vec3): number => Math.hypot(a.x - b.x, a.z - b.z)

describe('the place for a heap of stones', () => {
  it('is where the player looks', () => {
    const at = vec3(3, 0, -1)
    const spot = find(worldWith(), at)!
    expect(far(spot, at)).toBeLessThan(0.05)
    expect(Math.abs(spot.y)).toBeLessThan(0.02)
  })

  it('is a few steps ahead of somebody who looks at the sky or far away', () => {
    for (const at of [vec3(3, 4, 0), vec3(200, 1.6, 0)]) {
      const spot = find(worldWith(), at)!
      expect(spot.x).toBeGreaterThan(1.5)
      expect(spot.x).toBeLessThan(4)
      expect(Math.abs(spot.z)).toBeLessThan(0.1)
    }
  })

  it('is in front of a trunk, and beside a log, a stone or another thing', () => {
    const trunk = worldWith()
    trunk.addCapsule(vec3(3, 0, 0), vec3(3, 6, 0), 0.3, { type: 'tree', id: 1 })
    const before = find(trunk, vec3(3, 1.5, 0))!
    expect(before.x).toBeLessThan(3 - 0.3 - HEAP.radius)
    expect(far(before, vec3(3, 0, 0))).toBeLessThan(1.4)

    const log = worldWith()
    log.addCapsule(vec3(3, 0.2, -2), vec3(3, 0.2, 2), 0.2, { type: 'wood' })
    expect(Math.abs(find(log, vec3(3, 0.4, 0))!.x - 3)).toBeGreaterThan(0.2 + HEAP.radius * 0.8)

    const rock = worldWith()
    rock.addItem({ id: 4, kind: 'rock', variant: 0, scale: 1.5 }, vec3(3, 0.13, 0), { x: 0, y: 0, z: 0, w: 1 })
    expect(far(find(rock, vec3(3, 0.2, 0))!, vec3(3, 0, 0))).toBeGreaterThan(HEAP.radius)
  })

  it('does not care for twigs in between', () => {
    const world = worldWith()
    world.addCapsule(vec3(1, 0, 0), vec3(1, 3, 0), 0.03, { type: 'tree', id: 1 })
    const at = vec3(3, 0, 0)
    expect(far(find(world, at)!, at)).toBeLessThan(0.05)
  })

  it('is on level ground, if there is some around', () => {
    // A steep bank to the right, and a level floor to the left of it.
    const bank = (x: number): number => Math.max(0, x - 2.5) * 0.7
    const spot = find(worldWith(bank), vec3(3.4, bank(3.4), 0))!
    expect(spot.x).toBeLessThan(2.5)
    expect(spot.x).toBeGreaterThan(1)
    expect(find(worldWith((x) => x * 0.7), vec3(2.5, 1.75, 0))).toBeNull()
    // The top of a ridge sheds them to both sides, a hollow keeps them.
    const ridge = (x: number): number => -Math.abs(x - 3) * 0.5
    const [onRidge, inHollow] = [ridge, (x: number) => -ridge(x) - 0.5].map((height) => find(worldWith(height), vec3(3, height(3), 0)))
    expect(onRidge === null || Math.abs(onRidge.x - 3) > 0.3).toBe(true)
    expect(Math.abs(inHollow!.x - 3)).toBeLessThan(0.3)
  })

  it('is never where nobody may put anything, nor behind a wall', () => {
    const spot = find(worldWith(), vec3(3, 0, 0), (x) => x < 2)!
    expect(spot.x).toBeLessThan(2)
    expect(find(worldWith(), vec3(3, 0, 0), () => false)).toBeNull()

    const wall = worldWith()
    wall.addRuins([{ center: vec3(2, 1.5, 0), half: vec3(0.2, 1.5, 6), rotation: { x: 0, y: 0, z: 0, w: 1 }, material: 'stone' } as Parameters<PhysicsWorld['addRuins']>[0][number]])
    expect(find(wall, vec3(2, 1.4, 0))!.x).toBeLessThan(1.8 - HEAP.radius)
  })
})
