import { beforeAll, describe, expect, it } from 'vitest'
import type { ItemKind } from '../src/world/layout'
import { loadRapier, PhysicsWorld, STEP } from '../src/physics/physicsWorld'
import { Legs } from '../src/player/legs'
import { IDLE, Player } from '../src/player/player'
import { centerZ } from '../src/world/stream'

beforeAll(loadRapier)

const X = 66
const Z = centerZ(X)
const push = (kind: ItemKind, scale: number, options: { readonly run?: boolean; readonly forward?: number; readonly skip?: number; readonly variant?: number } = {}) => {
  const world = new PhysicsWorld()
  world.addGround(() => 0, { minX: X - 12, maxX: X + 12, minZ: Z - 12, maxZ: Z + 12 }, 0.5)
  const across = { x: 0, y: Math.SQRT1_2, z: 0, w: Math.SQRT1_2 }
  const item = world.addItem({ id: 7, kind, variant: options.variant ?? 0, scale }, { x: X + 1.2, y: 0.3, z: Z + 0.04 }, across)
  for (let t = 0; t < 1.5; t += STEP) world.step()
  const player = new Player(world, X, Z, () => 0)
  const legs = new Legs(world)
  const from = item.body.translation()
  let fastest = 0
  let highest = 0
  let load = 1
  for (let t = 0; t < 2; t += STEP) {
    player.step({ ...IDLE, forward: options.forward ?? 1, yaw: -Math.PI / 2, run: options.run ?? false }, STEP, { waterDepth: 0, load })
    load = legs.step(player, options.skip ?? null, STEP)
    world.step()
    const v = item.body.linvel()
    fastest = Math.max(fastest, Math.hypot(v.x, v.y, v.z))
    highest = Math.max(highest, player.feet.y)
  }
  const to = item.body.translation()
  return { moved: to.x - from.x, fastest, highest, mass: item.mass, walked: player.feet.x - X, height: to.y }
}

describe('pushing with the legs', () => {
  it('shoves a stick and a small rock ahead', () => {
    for (const result of [push('stick', 1), push('rock', 0.7)]) {
      expect(result.moved).toBeGreaterThan(0.5)
      expect(result.fastest).toBeLessThan(5)
      expect(result.height).toBeLessThan(0.5)
    }
  })

  it('moves a branch as well', () => {
    expect(push('branch', 0.9).moved).toBeGreaterThan(0.3)
  })

  it('a run sends things farther than a walk', () => {
    expect(push('rock', 0.7, { run: true }).fastest).toBeGreaterThan(push('rock', 0.7).fastest * 1.3)
  })

  it('a heavy rock gives way slowly and slows the player down', () => {
    const [heavy, light] = [push('rock', 1.6), push('rock', 0.7)]
    expect(heavy.mass).toBeGreaterThan(light.mass * 5)
    expect(heavy.fastest).toBeLessThan(light.fastest * 0.8)
    expect(heavy.walked).toBeLessThan(light.walked)
  })

  it('goes on with what has stopped the player', () => {
    const [rock, big] = [push('rock', 1.6), push('rock', 2)]
    expect(big.mass).toBeGreaterThan(80)
    expect(rock.moved).toBeGreaterThan(0.4)
    expect(big.moved).toBeGreaterThan(0.25)
    expect(push('log', 1.2).moved).toBeGreaterThan(0.9)
  })

  it('logs roll the farther the smaller they are, and the big ones slow the player down', () => {
    const [small, big, huge] = [0, 4, 5].map((variant) => push('log', 1, { variant })) as [ReturnType<typeof push>, ReturnType<typeof push>, ReturnType<typeof push>]
    expect(small.mass).toBeLessThan(15)
    expect(huge.mass).toBeGreaterThan(100)
    expect(small.moved).toBeGreaterThan(0.9)
    expect(small.fastest).toBeLessThan(3)
    for (const heavy of [big, huge]) {
      expect(heavy.moved).toBeGreaterThan(0.1)
      expect(heavy.fastest).toBeLessThan(small.fastest * 0.7)
      expect(heavy.walked).toBeLessThan(small.walked * 0.8)
    }
  })

  it('a run kicks a small log away', () => {
    expect(push('log', 1, { variant: 1, run: true }).fastest).toBeGreaterThan(push('log', 1, { variant: 1 }).fastest * 1.3)
  })

  it('nobody walks through a big rock or the end of a big log', () => {
    expect(push('log', 1, { variant: 5, run: true }).highest).toBeGreaterThan(0.05)
    expect(push('rock', 1.8, { run: true }).highest).toBeGreaterThan(0.05)
  })

  it('leaves things alone when standing, and never the one being dragged', () => {
    expect(Math.abs(push('stick', 1, { forward: 0 }).moved)).toBeLessThan(0.02)
    expect(Math.abs(push('stick', 1, { skip: 7 }).moved)).toBeLessThan(0.02)
  })
})
