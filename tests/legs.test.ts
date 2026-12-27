import { beforeAll, describe, expect, it } from 'vitest'
import type { ItemKind } from '../src/world/layout'
import { loadRapier, PhysicsWorld, STEP } from '../src/physics/physicsWorld'
import { footingAround } from '../src/player/footing'
import { Legs } from '../src/player/legs'
import { IDLE, Player } from '../src/player/player'
import { centerZ } from '../src/world/stream'

beforeAll(loadRapier)

const X = 66
const Z = centerZ(X)
const push = (kind: ItemKind, scale: number, options: { readonly run?: boolean; readonly forward?: number; readonly skip?: number; readonly variant?: number; readonly seconds?: number; readonly slow?: boolean } = {}) => {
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
  for (let t = 0; t < (options.seconds ?? 2); t += STEP) {
    player.step({ ...IDLE, forward: options.forward ?? 1, yaw: -Math.PI / 2, run: options.run ?? false, slow: options.slow ?? false }, STEP, { waterDepth: 0, load })
    load = legs.step(player, options.skip ?? null, STEP)
    world.step()
    const v = item.body.linvel()
    fastest = Math.max(fastest, Math.hypot(v.x, v.y, v.z))
    highest = Math.max(highest, player.feet.y)
  }
  const to = item.body.translation()
  return {
    moved: to.x - from.x, shifted: Math.hypot(to.x - from.x, to.z - from.z), fastest, highest, mass: item.mass, walked: player.feet.x - X, height: to.y,
    /** The walker has left the thing behind. */
    passed: player.feet.x > to.x,
    /** A boot can stand on top of it. */
    carries: (footingAround(world, player.feet)(to.x, to.z) ?? 0) > 0.04,
  }
}

describe('pushing with the legs', () => {
  it('shoves a stick ahead', () => {
    const result = push('stick', 1)
    expect(result.moved).toBeGreaterThan(0.5)
    expect(result.fastest).toBeLessThan(5)
    expect(result.height).toBeLessThan(0.5)
  })

  /** Shapes of natural rocks, and their sizes in the forest. */
  const ROCKS = { shapes: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], sizes: [0.62, 0.7, 0.8, 0.9, 1, 1.25, 1.5] } as const

  it('a small rock is scuffed a little way and left behind, not driven ahead like a ball', () => {
    for (const [scale, variant] of [[0.62, 0], [0.62, 3], [0.62, 7], [0.7, 0], [0.7, 7]] as const) {
      const result = push('rock', scale, { variant })
      const which = `shape ${variant}, ${result.mass.toFixed(1)} kg`
      expect(result.mass, which).toBeLessThan(4)
      expect(result.shifted, which).toBeGreaterThan(0.05)
      expect(result.shifted, which).toBeLessThan(0.4)
      expect(result.fastest, which).toBeLessThan(1)
      expect(result.height, which).toBeLessThan(0.2)
      expect(result.passed, which).toBe(true)
    }
  })

  it('a rock that takes both hands stays where it lies', () => {
    for (const scale of [1, 1.25, 1.5]) for (const variant of [0, 3, 7]) for (const run of [false, true]) {
      const result = push('rock', scale, { variant, run })
      const which = `shape ${variant}, ${result.mass.toFixed(1)} kg, ${run ? 'running' : 'walking'}`
      expect(result.mass, which).toBeGreaterThan(7)
      expect(result.shifted, which).toBeLessThan(0.03)
      expect(result.passed, which).toBe(true)
    }
  })

  it('the body goes on over a low rock that stays, and steps up onto a high one', () => {
    const [low, high, running] = [push('rock', 1), push('rock', 1.5), push('rock', 1.5, { run: true })]
    expect(low.highest).toBeLessThan(0.05)
    expect(low.walked).toBeGreaterThan(3.6)
    for (const over of [high, running]) {
      expect(over.highest).toBeGreaterThan(0.15)
      expect(over.shifted).toBeLessThan(0.03)
    }
  })

  it('whatever rock the legs do not move carries the boots, and none holds the walker up for long', () => {
    for (const scale of ROCKS.sizes) for (const variant of ROCKS.shapes) for (const slow of [false, true]) {
      const result = push('rock', scale, { variant, slow, seconds: slow ? 5 : 3 })
      const which = `shape ${variant}, size ${scale}, ${result.mass.toFixed(1)} kg, ${slow ? 'sneaking' : 'walking'}`
      expect(result.shifted, which).toBeLessThan(0.4)
      expect(result.passed, which).toBe(true)
      // Nobody loses more than the second and a bit that a step up takes.
      expect(result.walked, which).toBeGreaterThan(slow ? 3.7 : 3.4)
      if (result.shifted < 0.05) expect(result.carries, which).toBe(true)
    }
  })

  it('moves a branch as well', () => {
    expect(push('branch', 0.9).moved).toBeGreaterThan(0.3)
  })

  it('a run sends things farther than a walk', () => {
    expect(push('stick', 1, { run: true }).fastest).toBeGreaterThan(push('stick', 1).fastest * 1.3)
    expect(push('rock', 0.7, { run: true }).fastest).toBeGreaterThan(push('rock', 0.7).fastest * 1.3)
  })

  it('a run does not send a small rock far either', () => {
    for (const variant of [0, 3, 7]) expect(push('rock', 0.7, { variant, run: true }).shifted, `shape ${variant}`).toBeLessThan(0.7)
  })

  it('nobody moves a rock of their own weight by walking into it', () => {
    for (const run of [false, true]) {
      const big = push('rock', 2, { run })
      expect(big.mass).toBeGreaterThan(80)
      expect(big.shifted).toBeLessThan(0.03)
    }
  })

  it('goes on with a log that has stopped the player', () => {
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
