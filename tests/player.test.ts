import { beforeAll, describe, expect, it } from 'vitest'
import { levelDistance } from '../src/core/math'
import { loadRapier, PhysicsWorld, STEP } from '../src/physics/physicsWorld'
import { IDLE, Player, type MoveIntent } from '../src/player/player'
import { Hands, THROW } from '../src/player/hands'
import { rangeAt } from '../src/world/land/range'
import { bankHeight, centerZ, streamDistance, WORLD, zAt } from '../src/world/stream'
import { terrainHeight } from '../src/world/terrain'

beforeAll(loadRapier)

const forest = (minX: number, maxX: number) => {
  const world = new PhysicsWorld()
  world.addGround(terrainHeight, { minX, maxX, minZ: -22, maxZ: 22 }, 0.2)
  world.step()
  return world
}
const walk = (world: PhysicsWorld, player: Player, intent: Partial<MoveIntent>, seconds: number) => {
  for (let t = 0; t < seconds; t += STEP) { player.step({ ...IDLE, ...intent }, STEP); world.step() }
}

describe('player', () => {
  it('walks forward, faster when running, and stands on the ground', () => {
    const world = forest(50, 90)
    const [a, b] = [new Player(world, 60, zAt(60, 4)), new Player(world, 60, zAt(60, 5.5))]
    walk(world, a, { forward: 1, yaw: -Math.PI / 2 }, 2)
    walk(world, b, { forward: 1, yaw: -Math.PI / 2, run: true }, 2)
    expect(a.feet.x).toBeGreaterThan(62)
    expect(b.feet.x).toBeGreaterThan(a.feet.x + 1)
    expect(Math.abs(a.feet.y - terrainHeight(a.feet.x, a.feet.z))).toBeLessThan(0.15)
  })

  it('stands still on a slope', () => {
    const world = forest(0, 45)
    for (const [x, d] of [[12, 5], [18, -6], [24, 7], [30, -4], [38, 5]] as const) {
      const player = new Player(world, x, zAt(x, d))
      walk(world, player, { forward: 1 }, 0.5)
      walk(world, player, {}, 1)
      const { feet } = player
      walk(world, player, {}, 3)
      expect(levelDistance(player.feet, feet), `x=${x}`).toBeLessThan(0.004)
    }
  })

  it('cannot walk through a tree', () => {
    const world = forest(50, 90)
    const z = zAt(64, 5)
    const y = terrainHeight(64, z)
    world.addCapsule({ x: 64, y: y - 1, z }, { x: 64, y: y + 5, z }, 0.25, { type: 'tree', id: 1 })
    world.step()
    const player = new Player(world, 62, z)
    walk(world, player, { forward: 1, yaw: -Math.PI / 2 }, 3)
    expect(Math.hypot(player.feet.x - 64, player.feet.z - z)).toBeGreaterThan(0.45)
  })

  it('comes out of the valley, and stops where the thickets begin', () => {
    const world = new PhysicsWorld()
    world.addGround(terrainHeight, { minX: 160, maxX: 180, minZ: 0, maxZ: 48 }, 0.5)
    world.step()
    const player = new Player(world, 170, 10)
    walk(world, player, { forward: 1, yaw: Math.PI, run: true }, 6)
    expect(streamDistance(player.feet.x, player.feet.z)).toBeGreaterThan(WORLD.valley + 5)
    expect(player.atLimit).toBe(false)
    walk(world, player, { forward: 1, yaw: Math.PI, run: true }, 6)
    expect(player.feet.z).toBeGreaterThan(rangeAt(170, 1) - 0.5)
    expect(player.feet.z).toBeLessThanOrEqual(rangeAt(player.feet.x, 1) + 0.05)
    expect(player.atLimit).toBe(true)
  })

  it('can always climb out of the ravine', () => {
    const world = forest(0, 45)
    for (const x of [6, 10, 14, 18, 24, 30]) {
      let escaped = false
      // Follow the bed a little and try both banks, jumping as a player would.
      for (const dx of [0, 1.5, 3, -1.5]) for (const yaw of [0, Math.PI]) {
        if (escaped) break
        const player = new Player(world, x + dx, centerZ(x + dx))
        walk(world, player, { forward: 1, yaw, jump: true }, 3.5)
        escaped = player.feet.y > terrainHeight(x + dx, centerZ(x + dx)) + bankHeight(x + dx) * 0.7
      }
      expect(escaped, `stuck at x=${x}`).toBe(true)
    }
  })
})

describe('hands', () => {
  const level = { x: 0, y: 0, z: 0, w: 1 }
  const setup = () => {
    const world = new PhysicsWorld()
    world.addGround(() => 0, { minX: -12, maxX: 12, minZ: -12, maxZ: 12 }, 0.5)
    const hands = new Hands(world)
    const view = { eye: { x: 0, y: 1.6, z: 0 }, direction: { x: 1, y: 0, z: 0 } }
    const go = (seconds: number) => { for (let t = 0; t < seconds; t += STEP) { hands.step(view, STEP); world.step() } }
    return { world, hands, view, go }
  }

  it('aims at the closest item, else at a tree within reach, else at nothing', () => {
    const { world, hands } = setup()
    world.addItem({ id: 1, kind: 'rock', variant: 0, scale: 1 }, { x: 1.2, y: 0.12, z: 0 }, level)
    world.addCapsule({ x: 0, y: 0, z: 1.2 }, { x: 0, y: 4, z: 1.2 }, 0.2, { type: 'tree', id: 9 })
    world.step()
    const eye = { x: 0, y: 1.6, z: 0 }
    const down = { x: 0.63, y: -0.776, z: 0 }
    expect(hands.aim({ eye, direction: down })).toMatchObject({ type: 'item', id: 1 })
    expect(hands.aim({ eye, direction: { x: 0, y: 0, z: 1 } })).toMatchObject({ type: 'tree', id: 9 })
    expect(hands.aim({ eye, direction: { x: -1, y: 0, z: 0 } })).toBeNull()
  })

  it('picks up, carries and throws; a longer charge throws farther', () => {
    const distance = (charge: number) => {
      const { world, hands, view, go } = setup()
      const rock = world.addItem({ id: 1, kind: 'rock', variant: 1, scale: 0.7 }, { x: 1, y: 0.2, z: 0 }, level)
      go(0.5)
      expect(hands.take(1)).toBe('held')
      go(0.5)
      expect(rock.body.translation().y).toBeGreaterThan(1)
      expect(hands.throwHeld(view, charge)).toBe(1)
      expect(hands.state.mode).toBe('empty')
      go(2)
      return rock.body.translation().x
    }
    expect(distance(1)).toBeGreaterThan(distance(0.1) + 2)
  })

  it('throws light things faster than heavy ones', () => {
    expect(THROW.speed(0.4, 1)).toBeGreaterThan(THROW.speed(12, 1) * 1.8)
  })

  it('never releases an item inside or behind a trunk', () => {
    const { world, hands, view, go } = setup()
    const rock = world.addItem({ id: 1, kind: 'rock', variant: 1, scale: 1 }, { x: -1, y: 0.2, z: 0 }, level)
    world.addCapsule({ x: 0.75, y: 0, z: 0 }, { x: 0.75, y: 4, z: 0 }, 0.2, { type: 'tree', id: 1 })
    go(0.3)
    hands.take(1)
    go(0.3)
    hands.throwHeld(view, 1)
    go(1.5)
    expect(rock.body.translation().x).toBeLessThan(0.6)
  })

  it('drags a branch along the ground, and lets go when it is stuck', () => {
    const { world, hands, view, go } = setup()
    const branch = world.addItem({ id: 5, kind: 'branch', variant: 0, scale: 1 }, { x: 1.4, y: 0.2, z: 0 }, level)
    go(0.5)
    expect(hands.take(5, { x: 0.4, y: 0.1, z: 0 })).toBe('dragging')
    expect(hands.slowdown()).toBeLessThan(0.9)
    for (let t = 0; t < 3; t += STEP) { view.eye.x -= 1.1 * STEP; hands.step(view, STEP); world.step() }
    expect(branch.body.translation().x).toBeLessThan(-0.6)
    expect(branch.body.translation().y).toBeLessThan(1)
    view.eye.x -= 6
    hands.step(view, STEP)
    expect(hands.state.mode).toBe('empty')
  })
})
