import { beforeAll, describe, expect, it } from 'vitest'
import { levelDistance } from '../src/core/math'
import type { ItemKind } from '../src/world/layout'
import { loadRapier, PhysicsWorld, STEP } from '../src/physics/physicsWorld'
import { footingAround } from '../src/player/footing'
import { FREE, Legs, type Bed } from '../src/player/legs'
import { FIRMER } from '../src/world/bedding'
import { IDLE, Player } from '../src/player/player'
import { centerZ } from '../src/world/stream'

beforeAll(loadRapier)

const X = 66
const Z = centerZ(X)
interface Options {
  readonly run?: boolean; readonly slow?: boolean; readonly forward?: number; readonly skip?: number; readonly variant?: number; readonly seconds?: number
  /** Whether the key is down after so many seconds. All the time if left out. */
  readonly isPressed?: (time: number) => boolean
  /** How far away from the walker the thing lies in the beginning, metres. */
  readonly away?: number
  /** How it lies: a quarter turn is across the way, and nothing is along it. */
  readonly turned?: number
  readonly beside?: number
  readonly bed?: Bed
}
const FULL: Bed = { firmnessAt: () => 1, isAfloat: () => false }
const MUD: Bed = { ...FULL, firmnessAt: () => FIRMER.mud }
const push = (kind: ItemKind, scale: number, options: Options = {}) => {
  const world = new PhysicsWorld()
  world.addGround(() => 0, { minX: X - 12, maxX: X + 12, minZ: Z - 12, maxZ: Z + 12 }, 0.5)
  const turned = options.turned ?? Math.PI / 2
  const item = world.addItem({ id: 7, kind, variant: options.variant ?? 0, scale }, { x: X + (options.away ?? 1.2), y: 0.3, z: Z + (options.beside ?? 0.04) }, { x: 0, y: Math.sin(turned / 2), z: 0, w: Math.cos(turned / 2) })
  // Round ones roll for a while after they were dropped.
  for (let t = 0; t < 12 && !item.body.isSleeping(); t += STEP) world.step()
  const player = new Player(world, X, Z, () => 0)
  const legs = new Legs(world, options.bed ?? FULL)
  const from = item.body.translation()
  let fastest = 0
  let highest = 0
  let felt = FREE
  /** Seconds until it moved. */
  let movedAfter = Infinity
  for (let t = 0; t < (options.seconds ?? 2); t += STEP) {
    const forward = options.isPressed?.(t) ?? true ? options.forward ?? 1 : 0
    player.step({ ...IDLE, forward, yaw: -Math.PI / 2, run: options.run ?? false, slow: options.slow ?? false }, STEP, { waterDepth: 0, load: felt.load, legs: felt })
    felt = legs.step(player, options.skip ?? null, STEP)
    world.step()
    const v = item.body.linvel()
    fastest = Math.max(fastest, Math.hypot(v.x, v.y, v.z))
    highest = Math.max(highest, player.feet.y)
    if (Math.hypot(v.x, v.z) > 0.1) movedAfter = Math.min(movedAfter, t)
  }
  const to = item.body.translation()
  return {
    moved: to.x - from.x, shifted: levelDistance(to, from), fastest, highest, movedAfter, mass: item.mass, walked: player.feet.x - X, height: to.y,
    /** The walker has left the thing behind. */
    passed: player.feet.x > to.x,
    /** A boot can stand on top of it. */
    carries: (footingAround(world, player.feet)(to.x, to.z) ?? 0) > 0.04,
  }
}

describe('pushing with the legs', () => {
  it('a stick is scuffed along for a bit, and whoever walks on leaves it behind', () => {
    for (const variant of [0, 1, 4]) {
      const result = push('stick', 1, { variant })
      expect(result.moved, `${variant}`).toBeGreaterThan(0.02)
      expect(result.moved, `${variant}`).toBeLessThan(0.4)
      expect(result.fastest, `${variant}`).toBeLessThan(1.5)
      expect(result.passed, `${variant}`).toBe(true)
    }
  })

  /** Shapes of natural rocks, and their sizes in the forest. */
  const ROCKS = { shapes: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], sizes: [0.62, 0.7, 0.8, 0.9, 1, 1.25, 1.5] } as const

  it('a small rock is scuffed a little way and left behind, not driven ahead like a ball', () => {
    for (const [scale, variant] of [[0.62, 0], [0.62, 3], [0.62, 7], [0.7, 0], [0.7, 7]] as const) {
      const result = push('rock', scale, { variant })
      const which = `shape ${variant}, ${result.mass.toFixed(1)} kg`
      expect(result.mass, which).toBeLessThan(4)
      expect(result.shifted, which).toBeGreaterThan(0.01)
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
    expect(push('branch', 0.9).moved).toBeGreaterThan(0.02)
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
    expect(push('log', 1.2).moved).toBeGreaterThan(0.3)
  })

  it('logs roll the farther the smaller they are, and the big ones slow the player down', () => {
    const [small, big, huge] = [0, 4, 5].map((variant) => push('log', 1, { variant, seconds: 3 })) as [ReturnType<typeof push>, ReturnType<typeof push>, ReturnType<typeof push>]
    expect(small.mass).toBeLessThan(15)
    expect(huge.mass).toBeGreaterThan(100)
    expect(small.moved).toBeGreaterThan(0.25)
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

  const WOOD = [...[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((variant) => ['log', variant] as const), ...[0, 2, 5].map((variant) => ['branch', variant] as const)]

  it('no wood moves when somebody walks up to it and only nudges it, once or again and again', () => {
    const once = (time: number): boolean => time < 0.3
    const often = (time: number): boolean => time % 0.6 < 0.2
    for (const [kind, variant] of WOOD) for (const [name, isPressed] of [['once', once], ['often', often]] as const) {
      // Long enough for the taps to reach it, but not to go on over a thin branch.
      const seconds = kind === 'log' ? 4 : 1
      const result = push(kind, 1, { variant, away: 0.62, isPressed, seconds })
      expect(result.shifted, `${kind} ${variant}, ${name}`).toBeLessThan(kind === 'log' ? 0.03 : 0.12)
    }
  })

  it('a log stops whoever walks into it, and gives way a moment later: the heavier it is the later', () => {
    const [small, medium, huge] = [0, 4, 5].map((variant) => push('log', 1, { variant, away: 0.8, seconds: 4 })) as [ReturnType<typeof push>, ReturnType<typeof push>, ReturnType<typeof push>]
    // The way to the log takes a quarter of a second.
    expect(small.movedAfter).toBeGreaterThan(0.45)
    expect(small.movedAfter).toBeLessThan(0.9)
    expect(medium.movedAfter).toBeGreaterThan(small.movedAfter)
    expect(huge.movedAfter).toBeGreaterThan(medium.movedAfter)
    expect(huge.movedAfter).toBeLessThan(2)
    for (const log of [small, medium, huge]) expect(log.moved).toBeGreaterThan(0.25)
  })

  it('a log comes to rest as soon as nobody pushes it any more', () => {
    for (const variant of [0, 1, 2, 4, 6]) {
      const until = (seconds: number) => push('log', 1, { variant, away: 0.8, seconds, isPressed: (time) => time < 1.4 }).moved
      expect(until(1.4), `${variant}`).toBeGreaterThan(0.03)
      expect(until(2.4) - until(1.4), `${variant}`).toBeLessThan(0.2)
    }
  })

  it('what is kicked away meanwhile is not braked by the legs', () => {
    const rolls = (isKicked: boolean): number => {
      const world = new PhysicsWorld()
      world.addGround(() => 0, { minX: X - 12, maxX: X + 12, minZ: Z - 12, maxZ: Z + 12 }, 0.5)
      const item = world.addItem({ id: 7, kind: 'log', variant: 2, scale: 1 }, { x: X + 0.6, y: 0.2, z: Z }, { x: 0, y: Math.SQRT1_2, z: 0, w: Math.SQRT1_2 })
      const player = new Player(world, X, Z, () => 0)
      const legs = new Legs(world, FULL)
      let felt = FREE
      const go = (seconds: number, forward: number): void => {
        for (let t = 0; t < seconds; t += STEP) {
          player.step({ ...IDLE, forward, yaw: -Math.PI / 2 }, STEP, { waterDepth: 0, load: felt.load, legs: felt })
          felt = legs.step(player, null, STEP)
          world.step()
        }
      }
      go(0.6, 1)
      if (isKicked) legs.letGo(item.id)
      item.body.setLinvel({ x: 2.4, y: 0, z: 0 }, true)
      item.body.setAngvel({ x: 0, y: 0, z: -2.4 / 0.1 }, true)
      const from = item.body.translation().x
      go(0.8, 0)
      return item.body.translation().x - from
    }
    expect(rolls(true)).toBeGreaterThan(rolls(false) * 1.4)
  })

  it('mud holds everything longer, light things for good, and the heaviest logs are stepped over', () => {
    for (const variant of [0, 2]) {
      const [leaves, mud] = [push('log', 1, { variant, seconds: 4 }), push('log', 1, { variant, seconds: 4, bed: MUD })]
      expect(mud.movedAfter, `${variant}`).toBeGreaterThan(leaves.movedAfter + 0.3)
      expect(mud.moved, `${variant}`).toBeGreaterThan(0.1)
      expect(mud.moved, `${variant}`).toBeLessThan(leaves.moved)
    }
    for (const kind of ['stick', 'bark', 'branch'] as const) expect(push(kind, 1, { bed: MUD }).shifted, kind).toBeLessThan(0.03)
    for (const variant of [4, 5]) {
      const heavy = push('log', 1, { variant, seconds: 6, bed: MUD })
      expect(heavy.shifted, `${variant}`).toBeLessThan(0.1)
      expect(heavy.passed, `${variant}`).toBe(true)
      expect(heavy.highest, `${variant}`).toBeGreaterThan(0.2)
    }
  })

  it('what floats gives way at once', () => {
    const floating = push('log', 1, { variant: 0, away: 0.8, bed: { ...FULL, isAfloat: () => true } })
    const lying = push('log', 1, { variant: 0, away: 0.8 })
    expect(floating.movedAfter).toBeLessThan(lying.movedAfter - 0.2)
  })

  it('nobody drags a log along who walks past its side, and nobody is stopped by that', () => {
    for (const variant of [0, 3, 5]) {
      const result = push('log', 1, { variant, turned: 0, beside: 0.42, away: 2 })
      expect(result.shifted, `${variant}`).toBeLessThan(0.03)
      expect(result.walked, `${variant}`).toBeGreaterThan(3.5)
    }
  })

  it('leaves things alone when standing, and never the one being dragged', () => {
    expect(Math.abs(push('stick', 1, { forward: 0 }).moved)).toBeLessThan(0.02)
    expect(Math.abs(push('stick', 1, { skip: 7 }).moved)).toBeLessThan(0.02)
  })
})
