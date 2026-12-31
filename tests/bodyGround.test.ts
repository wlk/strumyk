import { beforeAll, describe, expect, it } from 'vitest'
import { steepness, vec3 } from '../src/core/math'
import { FILTER, loadRapier, PhysicsWorld } from '../src/physics/physicsWorld'
import { Ground } from '../src/world/ground'
import { zAt } from '../src/world/stream'
import { addEditableGround } from './streamScene'

const DOWN = vec3(0, -1, 0)
/** So far to the side a wall of earth may stand for the body, metres. */
const ASIDE = 0.055

/** Steep banks, the bed of the stream and the ground above them, as the body and as things feel it. */
const bank = () => {
  const [world, ground] = [new PhysicsWorld(), new Ground({ minX: -160, maxX: -136 })]
  addEditableGround(world, ground)
  world.step()
  const topFor = (filter: number) => (x: number, z: number): number => {
    const from = ground.heightAt(x, z) + 1.5
    return from - world.castRay(vec3(x, from, z), DOWN, 3, filter)!.distance
  }
  return { world, ground, forBody: topFor(FILTER.body), forThings: topFor(FILTER.world) }
}
let scene: ReturnType<typeof bank>
beforeAll(async () => {
  await loadRapier()
  scene = bank()
})

describe('the ground that carries the body', () => {
  it('is as high as the one that things lie on, across the borders of its pieces too', () => {
    const { ground, forBody, forThings } = scene
    const off: number[] = []
    // Never exactly between two cells: a ray slips through there.
    for (let x = -159.013; x < -137; x += 0.371) for (let z = -13.417; z < 13.4; z += 0.2913) {
      const by = Math.abs(forBody(x, z) - forThings(x, z))
      off.push(by)
      // On a wall it is as far above or below as a few centimetres to the side make there.
      expect(by, `at ${x.toFixed(2)}, ${z.toFixed(2)}`).toBeLessThan(ASIDE * (1 + steepness((px, pz) => ground.heightAt(px, pz), x, z, 0.1)))
    }
    off.sort((a, b) => a - b)
    expect(off[Math.floor(off.length * 0.95)]).toBeLessThan(0.02)
  })

  it('reaches as far to both sides, up to where the land beside the valley begins', () => {
    const { forBody, forThings } = scene
    for (let x = -159.013; x < -137; x += 0.931) for (const z of [-13.937, 13.937]) expect(Math.abs(forBody(x, z) - forThings(x, z)), `at ${x.toFixed(2)}, ${z}`).toBeLessThan(ASIDE)
  })

  it('has fewer corners: with each step all triangles around the body are gone through several times', () => {
    const { rapier } = scene.world
    const met = (filter: number): number => {
      let corners = 0
      rapier.collidersWithAabbIntersectingAabb(vec3(-150, 0, zAt(-150, 5)), vec3(0.3, 50, 0.3), (collider) => {
        const { heights } = collider.shape as unknown as { heights?: Float32Array }
        if (heights && ((collider.collisionGroups() & 0xffff) & (filter >>> 16)) !== 0) corners += heights.length
        return true
      })
      return corners
    }
    expect(met(FILTER.body)).toBeGreaterThan(0)
    expect(met(FILTER.body)).toBeLessThan(met(FILTER.world) * 0.3)
  })

  it('sinks where somebody digs, and rises where they heap up', () => {
    const { world, ground, forBody } = scene
    const [x, z] = [-150, zAt(-150, 6)]
    const before = forBody(x, z)
    for (let n = 0; n < 6; n++) ground.dig(x, z)
    world.step()
    expect(before - forBody(x, z)).toBeGreaterThan((before - ground.heightAt(x, z)) * 0.6)
    const [hx, hz] = [-146, zAt(-146, 6)]
    const flat = forBody(hx, hz)
    ground.heap(hx, hz, 0.05)
    world.step()
    expect(forBody(hx, hz) - flat).toBeGreaterThan(0.03)
  })
})
