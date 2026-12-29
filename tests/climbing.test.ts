import { beforeAll, describe, expect, it } from 'vitest'
import { levelDistance } from '../src/core/math'
import { loadRapier, PhysicsWorld, STEP } from '../src/physics/physicsWorld'
import { IDLE, Player, type MoveIntent } from '../src/player/player'
import { centerZ } from '../src/world/stream'

beforeAll(loadRapier)

const X = 66
const Z = centerZ(X)
const EAST = -Math.PI / 2
/** Level ground, or a slope, with one trunk whose top is `top` metres higher than the ground below the player. */
const scene = (top: number, from: readonly [number, number], to: readonly [number, number], type: 'wood' | 'stone' = 'wood', r = 0.18, slope = 0) => {
  const world = new PhysicsWorld()
  const heightAt = (x: number): number => (x - X) * slope
  world.addGround(heightAt, { minX: X - 12, maxX: X + 12, minZ: Z - 12, maxZ: Z + 12 }, 0.5)
  world.addCapsule({ x: X + from[0], y: top - r, z: Z + from[1] }, { x: X + to[0], y: top - r, z: Z + to[1] }, r, { type })
  world.step()
  const player = new Player(world, X, Z, heightAt)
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

  it.each([0.05, 0.06, 0.08, 0.1, 0.12, 0.14])('nobody gets stuck at a trunk that lies on the ground and is %s m thick to its middle', (radius) => {
    for (const intent of [{ forward: 1, slow: true }, { forward: 1 }, { forward: 1, run: true }]) for (const away of [1.3, 1.5, 1.7]) {
      const { player, walk } = scene(radius * 1.9, [away, -3], [away, 3], 'wood', radius)
      walk(intent.slow ? 4 : 2.2, intent)
      expect(player.feet.x, `${JSON.stringify(intent)}, ${away} m away`).toBeGreaterThan(X + away + 0.5)
      expect(player.feet.y).toBeLessThan(0.1)
    }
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

  it.each([0.45, 0.6, 0.75])('Space climbs a trunk on a bank with a slope of %s as well, also after pushing against it', (slope) => {
    const { player, walk } = scene(1.15, [0.55, -3], [0.55, 3], 'wood', 0.18, slope)
    walk(1, { forward: 1 })
    expect(player.isClimbing).toBe(false)
    expect(player.climbable(EAST)).toBe(true)
    walk(STEP, { forward: 1, jump: true })
    expect(player.isClimbing).toBe(true)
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
    expect(levelDistance(player.feet, feet)).toBeLessThan(0.1)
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

  it('a loose rock is stepped onto by walking on, and never asks for the jump key', () => {
    const rockAhead = (size: number) => {
      const { world, player, walk } = scene(0.5, [9, -3], [9, 3])
      const rock = world.addItem({ id: 7, kind: 'rock', variant: 0, scale: size }, { x: X + 1.6 + 0.2 * size, y: 0.1 * size, z: Z }, { x: 0, y: 0, z: 0, w: 1 })
      walk(1)
      return { player, walk, top: rock.body.translation().y + 0.085 * size, from: rock.body.translation().x }
    }
    const low = rockAhead(1.5)
    expect(low.top).toBeGreaterThan(0.2)
    expect(low.walk(1.6, { forward: 1 })).toBeGreaterThan(low.top - 0.05)
    expect(low.player.feet.x).toBeGreaterThan(low.from)
    // The hint for the jump key speaks of a trunk.
    for (const size of [1.5, 5, 6, 7, 8]) {
      const { player, walk } = rockAhead(size)
      let asked = false
      for (let t = 0; t < 1.5; t += 0.05) {
        walk(0.05, { forward: 1 })
        asked ||= player.climbable(EAST)
      }
      expect(asked, `size ${size}`).toBe(false)
    }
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
