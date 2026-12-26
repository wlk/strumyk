import { beforeAll, describe, expect, it } from 'vitest'
import { loadRapier, PhysicsWorld, STEP } from '../src/physics/physicsWorld'
import { IDLE, Player, type MoveIntent } from '../src/player/player'
import { centerZ } from '../src/world/stream'

beforeAll(loadRapier)

const X = 66
const Z = centerZ(X)
const EAST = -Math.PI / 2
/** Level ground with one trunk whose top is `top` metres up. */
const scene = (top: number, from: readonly [number, number], to: readonly [number, number], type: 'wood' | 'stone' = 'wood') => {
  const world = new PhysicsWorld()
  world.addGround(() => 0, { minX: X - 12, maxX: X + 12, minZ: Z - 12, maxZ: Z + 12 }, 0.5)
  const r = 0.18
  world.addCapsule({ x: X + from[0], y: top - r, z: Z + from[1] }, { x: X + to[0], y: top - r, z: Z + to[1] }, r, { type })
  world.step()
  const player = new Player(world, X, Z, () => 0)
  const walk = (seconds: number, intent: Partial<MoveIntent> = {}) => {
    let highest = -1
    for (let t = 0; t < seconds; t += STEP) {
      player.step({ ...IDLE, yaw: EAST, ...intent }, STEP)
      world.step()
      highest = Math.max(highest, player.feet.y)
    }
    return highest
  }
  walk(0.3)
  return { world, player, walk }
}

describe('fallen trunks', () => {
  it.each([0.3, 0.5, 0.75])('a trunk %s m high in the way is climbed over by walking on', (top) => {
    const { player, walk } = scene(top, [2, -3], [2, 3])
    expect(walk(4, { forward: 1 })).toBeGreaterThan(top - 0.05)
    expect(player.feet.x).toBeGreaterThan(X + 3)
    expect(player.feet.y).toBeLessThan(0.1)
  })

  it('a high trunk stops the walk, but Space climbs it', () => {
    const { player, walk } = scene(1.15, [2, -3], [2, 3])
    expect(walk(2, { forward: 1 })).toBeLessThan(0.2)
    expect(player.climbable(EAST)).toBe(true)
    walk(0.05, { forward: 1, jump: true })
    walk(1.2)
    expect(player.feet.y).toBeCloseTo(1.15, 1)
    expect(player.standsOnWood).toBe(true)
  })

  it('moves the eyes smoothly, up and down', () => {
    const { player, walk } = scene(0.7, [2, -3], [2, 3])
    let last = player.eye().y
    for (let i = 0; i < 240; i++) {
      walk(STEP / 2, { forward: 1 })
      expect(Math.abs(player.eye().y - last)).toBeLessThan(0.11)
      last = player.eye().y
    }
    expect(player.feet.x).toBeGreaterThan(X + 3)
  })

  it('a trunk can be walked along like a bridge, without aiming exactly', () => {
    const { player, walk } = scene(0.7, [1, 0.1], [9, 0.1])
    walk(1.4, { forward: 1 })
    expect(player.standsOnWood).toBe(true)
    for (const off of [0.2, -0.25, 0.2]) {
      walk(1, { forward: 1, yaw: EAST + off })
      expect(player.feet.y, `at ${player.feet.x - X}`).toBeGreaterThan(0.6)
    }
    expect(player.feet.x).toBeGreaterThan(X + 4)
    walk(0.5)
    const { feet } = player
    walk(2)
    expect(Math.hypot(player.feet.x - feet.x, player.feet.z - feet.z)).toBeLessThan(0.1)
    // Walking off to the side is still possible.
    walk(1.2, { forward: 1, yaw: 0 })
    expect(player.feet.y).toBeLessThan(0.1)
  })

  it('does not climb without room above, nor anything that is not wood', () => {
    const low = scene(0.6, [2, -3], [2, 3])
    low.world.addCapsule({ x: X + 2, y: 1.7, z: Z - 3 }, { x: X + 2, y: 1.7, z: Z + 3 }, 0.3, { type: 'wood' })
    low.world.step()
    expect(low.walk(2, { forward: 1 })).toBeLessThan(0.45)
    const boxed = scene(0.6, [2, -3], [2, 3])
    // A branch right over the player's head, not over the trunk.
    boxed.world.addCapsule({ x: X + 1.45, y: 2.1, z: Z - 3 }, { x: X + 1.45, y: 2.1, z: Z + 3 }, 0.1, { type: 'wood' })
    boxed.world.step()
    expect(boxed.walk(2, { forward: 1 })).toBeLessThan(0.45)
    const stone = scene(0.75, [2, -3], [2, 3], 'stone')
    expect(stone.walk(2, { forward: 1 })).toBeLessThan(0.45)
  })

  it.each([['wood', 0.09], ['tree', 0.06], ['stone', 0.09]] as const)('does not climb through a %s that stands in front of a low trunk', (type, radius) => {
    const { world, player, walk } = scene(0.5, [2.55, -3], [2.55, 3])
    const owner = type === 'tree' ? { type, id: 0 } : { type }
    // A rail at chest height, higher than anybody can climb, with the trunk right behind it.
    world.addCapsule({ x: X + 2.2, y: 1.45, z: Z - 3 }, { x: X + 2.2, y: 1.45, z: Z + 3 }, radius, owner)
    world.addCapsule({ x: X + 2.2, y: 0.9, z: Z - 3 }, { x: X + 2.2, y: 0.9, z: Z + 3 }, radius, owner)
    world.step()
    walk(3, { forward: 1 })
    walk(0.1, { forward: 1, jump: true })
    walk(2, { forward: 1 })
    expect(player.feet.x).toBeLessThan(X + 2.2)
  })
})
