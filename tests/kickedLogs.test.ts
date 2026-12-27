import { beforeAll, describe, expect, it } from 'vitest'
import { vec3 } from '../src/core/math'
import { loadRapier, PhysicsWorld, STEP } from '../src/physics/physicsWorld'
import { begin, goOn, pushOf, type Push } from '../src/player/kickedThing'

beforeAll(loadRapier)

/** Somebody who looks along +x, and down at what lies there. */
const VIEW = vec3(1, -0.6, 0)
const ACROSS = { x: 0, y: Math.SQRT1_2, z: 0, w: Math.SQRT1_2 }
/** Until everything lies still again, seconds. */
const WATCHED = 6

/** A log lies across the way on level ground, and a boot meets the middle of its near side. `way`: how far it gets, metres. */
const kickedLog = (variant: number, scale = 1): { readonly way: number; readonly mass: number } => {
  const world = new PhysicsWorld()
  world.addGround(() => 0, { minX: -12, maxX: 12, minZ: -12, maxZ: 12 }, 0.5)
  const log = world.addItem({ id: 1, kind: 'log', variant, scale }, { x: 0, y: 0.3, z: 0 }, ACROSS)
  for (let t = 0; t < 2; t += STEP) world.step()
  const from = log.body.translation()
  const near = world.castRay(vec3(from.x - 1, from.y, from.z), vec3(1, 0, 0), 2)!.point
  let push: Push | null = begin(pushOf(log, near, VIEW))
  for (let t = 0; t < WATCHED; t += STEP) {
    world.step()
    push = push && goOn(push, STEP)
  }
  const result = { way: log.body.translation().x - from.x, mass: log.mass }
  world.dispose()
  return result
}

/** By their number in `LOG_SIZES`. */
const FIREWOOD = [0, 6, 7]
const [POLE, THICK_PIECE, THICK_TRUNK, BIG_TRUNK] = [8, 9, 4, 5] as const

describe('logs that are kicked on level ground', () => {
  it('firewood rolls away for two steps and more', () => {
    for (const variant of FIREWOOD) {
      const { way, mass } = kickedLog(variant)
      expect(mass, `log ${variant}`).toBeLessThan(12)
      expect(way, `log ${variant}`).toBeGreaterThan(1.6)
      expect(way, `log ${variant}`).toBeLessThan(3.5)
    }
  })

  it('a short thick piece of firewood is lighter than a thin pole of three metres, and goes further', () => {
    const [piece, pole] = [kickedLog(7), kickedLog(POLE)]
    expect(pole.mass).toBeGreaterThan(piece.mass * 1.5)
    expect(piece.way).toBeGreaterThan(pole.way * 2)
    expect(pole.way).toBeGreaterThan(0.2)
  })

  it('a piece of a thick trunk rolls on for a step, a trunk as thick and twice as long only gives way', () => {
    const [piece, trunk] = [kickedLog(THICK_PIECE), kickedLog(THICK_TRUNK)]
    expect(piece.way).toBeGreaterThan(0.7)
    expect(trunk.way).toBeGreaterThan(0.05)
    expect(trunk.way).toBeLessThan(0.4)
  })

  it('a trunk of more than 100 kg stays where it lies', () => {
    const { way, mass } = kickedLog(BIG_TRUNK)
    expect(mass).toBeGreaterThan(100)
    expect(Math.abs(way)).toBeLessThan(0.1)
  })

  it.each([1, 2, 3, 6, 7, 8, 9])('of two logs of shape %i the bigger one does not get as far', (variant) => {
    const [small, big] = [kickedLog(variant, 0.9), kickedLog(variant, 1.12)]
    expect(big.mass).toBeGreaterThan(small.mass * 1.9)
    expect(big.way).toBeLessThan(small.way * 0.85)
  })
})
