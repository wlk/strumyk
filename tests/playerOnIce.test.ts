import { beforeAll, describe, expect, it } from 'vitest'
import { add, vec3 } from '../src/core/math'
import { loadRapier, PhysicsWorld, STEP } from '../src/physics/physicsWorld'
import { IDLE, ONTO_ICE, Player, type MoveIntent } from '../src/player/player'

const [X, Z] = [60, 0]
const EAST = -Math.PI / 2
/** The ice begins this far east of where the walker starts, metres. */
const EDGE = 1

beforeAll(loadRapier)

/**
 * A level bed with water above it that is frozen east of the edge, `depth` metres deep. Ice has no collider:
 * the body is only told how high it is, and whether it holds.
 */
const scene = (depth: number, startOnIce = false, higher = 0) => {
  const world = new PhysicsWorld()
  world.addGround(() => 0, { minX: X - 12, maxX: X + 12, minZ: Z - 12, maxZ: Z + 12 }, 0.5)
  world.step()
  // `thin`: it holds somebody who is on it already, but nobody else.
  const ice = { holds: true, thin: false, askedOnIt: [] as boolean[] }
  // `higher`: behind a weir, three metres on, the water and its ice lie so much higher.
  const player = new Player(world, X, Z, () => 0, (x, _z, onIt) => {
    ice.askedOnIt.push(onIt)
    return ice.holds && (onIt || !ice.thin) && x > X + EDGE ? depth + (x > X + EDGE + 3 ? higher : 0) : null
  })
  if (startOnIce) player.teleport(X + EDGE + 2, Z)
  const move = (seconds: number, intent: Partial<MoveIntent> = {}, seen: () => void = () => {}) => {
    for (let t = 0; t < seconds; t += STEP) {
      player.step({ ...IDLE, yaw: EAST, ...intent }, STEP)
      world.step()
      seen()
    }
  }
  move(0.3)
  return { player, move, ice }
}

describe('a walker and the ice', () => {
  it('steps up onto ice out of shallow water, and walks on top of it', () => {
    const { player, move } = scene(0.2)
    expect(player.standsOnIce).toBe(false)
    expect(player.feet.y).toBeCloseTo(0, 1)
    move(2.5, { forward: 1 })
    expect(player.feet.x).toBeGreaterThan(X + EDGE + 1)
    expect(player.standsOnIce).toBe(true)
    expect(player.isGrounded).toBe(true)
    expect(player.feet.y).toBeCloseTo(0.2, 1)
    // Back to the bank: down into the open water again.
    move(3.5, { forward: -1 })
    expect(player.feet.x).toBeLessThan(X + EDGE)
    expect(player.standsOnIce).toBe(false)
    expect(player.feet.y).toBeCloseTo(0, 1)
  })

  it('is still held by thin ice after a rest on something that stands on it', () => {
    const { player, move, ice } = scene(0.5, true)
    ice.thin = true
    move(0.2)
    expect(player.standsOnIce).toBe(true)
    const { feet } = player
    const rest = (): void => {
      expect(player.sitDown({ from: feet, boots: feet, top: add(feet, vec3(0.4, 0.45, 0)), yaw: -EAST, hangs: false, item: null, before: null, onGround: false }, Math.PI)).toBe(true)
      move(2)
      // The seat carries them, not the ice.
      expect(player.standsOnIce).toBe(false)
      player.standUp()
      move(1.5)
      expect(player.isSitting).toBe(false)
    }
    rest()
    expect(player.standsOnIce).toBe(true)
    expect(player.feet.y).toBeCloseTo(0.5, 1)
    // It may have melted meanwhile.
    ice.holds = false
    rest()
    expect(player.standsOnIce).toBe(false)
    expect(player.feet.y).toBeCloseTo(0, 1)
  })

  it('does not get up onto it out of water that reaches to the knees', () => {
    const { player, move } = scene(ONTO_ICE + 0.15)
    move(2.5, { forward: 1 })
    expect(player.feet.x).toBeGreaterThan(X + EDGE + 1)
    expect(player.standsOnIce).toBe(false)
    expect(player.feet.y).toBeCloseTo(0, 1)
  })

  it('goes on with a walk on it, where it holds', () => {
    const { player } = scene(0.5, true)
    expect(player.standsOnIce).toBe(true)
    expect(player.feet.y).toBeCloseTo(0.5, 1)
  })

  it('jumps on it and comes down on it again', () => {
    const { player, move } = scene(0.5, true)
    let [highest, lowest] = [-Infinity, Infinity]
    move(STEP, { jump: true })
    expect(player.standsOnIce).toBe(false)
    move(1.2, {}, () => { [highest, lowest] = [Math.max(highest, player.feet.y), Math.min(lowest, player.feet.y)] })
    expect(highest).toBeGreaterThan(0.8)
    expect(lowest).toBeGreaterThan(0.45)
    expect(player.standsOnIce).toBe(true)
    expect(player.feet.y).toBeCloseTo(0.5, 1)
  })

  it.each([0.01, 0.2, ONTO_ICE + 0.3])('stays dry however long it stands there, and goes down as soon as the ice breaks, %f m above the bed', (depth) => {
    const { player, move, ice } = scene(depth, true)
    const onIce: boolean[] = []
    move(3, {}, () => { onIce.push(player.standsOnIce) })
    expect(onIce).not.toContain(false)
    ice.holds = false
    move(STEP / 2)
    expect(player.standsOnIce).toBe(false)
    move(1)
    expect(player.feet.y).toBeCloseTo(0, 1)
  })

  it('goes down to the bed when the ice under it breaks', () => {
    const { player, move, ice } = scene(ONTO_ICE + 0.3, true)
    ice.holds = false
    move(1)
    expect(player.standsOnIce).toBe(false)
    expect(player.isGrounded).toBe(true)
    expect(player.feet.y).toBeCloseTo(0, 1)
    // And does not come up again by itself when it freezes over: the water is too deep to step out of, or to jump out of.
    ice.holds = true
    move(1, { forward: 1 })
    expect(player.standsOnIce).toBe(false)
    move(STEP, { jump: true })
    move(1.2)
    expect(player.standsOnIce).toBe(false)
    expect(player.feet.y).toBeCloseTo(0, 1)
  })

  it('jumps out of a hole in shallow water onto the ice beside it', () => {
    const { player, move } = scene(0.25)
    move(0.55, { forward: 1 })
    expect(player.feet.x).toBeLessThan(X + EDGE)
    move(STEP, { forward: 1, jump: true })
    move(1.2, { forward: 1 })
    expect(player.standsOnIce).toBe(true)
    expect(player.feet.y).toBeCloseTo(0.25, 1)
  })

  it('stays on top where the ice lies higher behind a weir, and where it lies lower', () => {
    const { player, move } = scene(0.5, true, 0.2)
    move(2, { forward: 1 })
    expect(player.feet.x).toBeGreaterThan(X + EDGE + 3.3)
    expect(player.standsOnIce).toBe(true)
    expect(player.feet.y).toBeCloseTo(0.7, 1)
    move(2, { forward: -1 })
    expect(player.feet.x).toBeLessThan(X + EDGE + 2.7)
    expect(player.standsOnIce).toBe(true)
    expect(player.feet.y).toBeCloseTo(0.5, 1)
  })

  it('asks for ice that still holds whoever stands on it, and for ice to step onto otherwise', () => {
    const { move, ice } = scene(0.2)
    expect(ice.askedOnIt.every((onIt) => !onIt)).toBe(true)
    move(2.5, { forward: 1 })
    ice.askedOnIt.length = 0
    move(0.2)
    expect(ice.askedOnIt.length).toBeGreaterThan(0)
    expect(ice.askedOnIt.every((onIt) => onIt)).toBe(true)
  })

  it('walks as fast on it as on the ground, and sees no step where there is none', () => {
    const { player, move } = scene(0.5, true)
    move(1, { forward: 1 })
    const before = player.feet
    let [highest, lowest] = [-Infinity, Infinity]
    move(1, { forward: 1 }, () => { [highest, lowest] = [Math.max(highest, player.eye(1).y), Math.min(lowest, player.eye(1).y)] })
    expect(player.feet.x - before.x).toBeGreaterThan(1.2)
    expect(highest - lowest).toBeLessThan(0.08)
  })
})
