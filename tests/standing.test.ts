import RAPIER from '@dimforge/rapier3d-compat'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { vec3 } from '../src/core/math'
import { loadRapier, PhysicsWorld, STEP } from '../src/physics/physicsWorld'
import { IDLE, Player, type MoveIntent } from '../src/player/player'
import { zAt } from '../src/world/stream'
import { terrainHeight } from '../src/world/terrain'
import { LEVEL } from './streamScene'

beforeAll(loadRapier)

/** After this time nobody who stands keeps looking at the ground, seconds. */
const AT_REST = 1.2
const X = 60
const Z = zAt(X, 4)
/** Somebody who has come to a halt on the bank. */
const standing = (build: (world: PhysicsWorld) => void = () => undefined) => {
  const world = new PhysicsWorld()
  world.addGround(terrainHeight, { minX: X - 8, maxX: X + 8, minZ: Z - 8, maxZ: Z + 8 }, 0.2)
  build(world)
  for (let t = 0; t < 2.5; t += STEP) world.step()
  const player = new Player(world, X, Z)
  const go = (seconds: number, intent: Partial<MoveIntent> = {}) => {
    for (let t = 0; t < seconds; t += STEP) {
      player.step({ ...IDLE, ...intent }, STEP)
      world.step()
    }
  }
  return { world, player, go }
}

describe('somebody who stands', () => {
  it('costs the physics engine next to nothing', () => {
    const { go } = standing()
    go(AT_REST)
    const asked = vi.spyOn(RAPIER.KinematicCharacterController.prototype, 'computeColliderMovement')
    go(1)
    expect(asked.mock.calls.length).toBeLessThan(15)
    asked.mockClear()
    go(1, { forward: 1 })
    expect(asked.mock.calls.length).toBeGreaterThan(55)
    asked.mockRestore()
  })

  it('jumps, walks off and crouches at once', () => {
    for (let wait = AT_REST; wait < AT_REST + 0.1; wait += STEP) {
      const { player, go } = standing()
      go(wait)
      const { feet } = player
      go(STEP / 2, { jump: true })
      expect(player.feet.y - feet.y).toBeGreaterThan(0.04)
    }
    const { player, go } = standing()
    go(AT_REST)
    const { feet } = player
    go(STEP / 2, { crouch: true })
    expect(player.isCrouching).toBe(true)
    expect(Math.abs(player.feet.y - feet.y)).toBeLessThan(0.002)
    go(0.3)
    expect(player.isCrouching).toBe(false)
    go(3 * STEP, { forward: 1 })
    expect(Math.hypot(player.feet.x - feet.x, player.feet.z - feet.z)).toBeGreaterThan(0.005)
  })

  it('falls when the stone under the feet is taken away', () => {
    const { world, player, go } = standing((w) => { w.addItem({ id: 1, kind: 'rock', variant: 0, scale: 2.4 }, vec3(X, terrainHeight(X, Z) + 0.25, Z), LEVEL) })
    const stone = world.items.get(1)!
    const top = stone.body.translation()
    player.teleport(top.x, top.z)
    player.resume(vec3(top.x, top.y + 0.6, top.z), false)
    go(AT_REST + 1)
    const stood = player.feet.y
    expect(player.standsOn).toBe('item')
    world.setStored(stone, true)
    go(0.4)
    expect(player.feet.y).toBeLessThan(stood - 0.1)
    expect(Math.abs(player.feet.y - terrainHeight(player.feet.x, player.feet.z))).toBeLessThan(0.1)
  })

  it('is lifted by soil that is heaped up under the feet', () => {
    let ground = (x: number, z: number): number => terrainHeight(x, z)
    const { world } = standing()
    const player = new Player(world, X, Z, (x, z) => ground(x, z))
    const go = (seconds: number) => { for (let t = 0; t < seconds; t += STEP) player.step(IDLE, STEP) }
    go(AT_REST)
    const before = player.feet.y
    ground = (x, z) => terrainHeight(x, z) + 0.4
    go(0.15)
    expect(player.feet.y).toBeGreaterThan(before + 0.2)
  })
})
