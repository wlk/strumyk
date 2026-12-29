import { beforeAll, describe, expect, it } from 'vitest'
import { loadRapier, PhysicsWorld, STEP } from '../src/physics/physicsWorld'
import { IDLE, Player, type MoveIntent } from '../src/player/player'

const SECONDS = 2

/** How far somebody gets up (or slides down) in the forest on a slope of so many degrees, metres. */
const climbed = (degrees: number, forward: 0 | 1, how: Partial<MoveIntent> = {}): number => {
  const rise = Math.tan((degrees * Math.PI) / 180)
  // Flat ground, then a slope that goes up toward -z.
  const height = (_x: number, z: number): number => Math.max(0, -z * rise)
  const world = new PhysicsWorld()
  world.addGround(height, { minX: -8, maxX: 8, minZ: -8, maxZ: 8 }, 0.1)
  world.step()
  const player = new Player(world, 0, -2, height)
  const start = player.feet.y
  for (let t = 0; t < SECONDS; t += STEP) player.step({ ...IDLE, ...how, forward }, STEP)
  return player.feet.y - start
}

describe('slopes in the forest', () => {
  beforeAll(loadRapier)

  it('steep banks hold people back, gentle ones do not', () => {
    expect(climbed(20, 1)).toBeGreaterThan(0.7)
    for (const how of [{}, { slow: true }, { crouch: true }]) expect(climbed(45, 1, how)).toBeLessThan(0.3)
  })

  it('up to 40 degrees anybody gets up who begins to walk at the foot of the slope, however slow they are', () => {
    for (const degrees of [30, 35, 40]) {
      expect(climbed(degrees, 1)).toBeGreaterThan(1)
      for (const how of [{ slow: true }, { crouch: true }]) expect(climbed(degrees, 1, how)).toBeGreaterThan(0.4)
    }
  })

  it('where it is too steep to stand one slides down', () => {
    expect(climbed(45, 0)).toBeGreaterThan(-0.05)
    expect(climbed(60, 0)).toBeLessThan(-0.4)
  })
})
