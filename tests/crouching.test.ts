import { beforeAll, describe, expect, it } from 'vitest'
import { loadRapier, PhysicsWorld, STEP } from '../src/physics/physicsWorld'
import { DoubleTap } from '../src/player/doubleTap'
import { IDLE, Player, type MoveIntent } from '../src/player/player'
import { centerZ } from '../src/world/stream'

beforeAll(loadRapier)

const X = 66
const Z = centerZ(X)
const EAST = -Math.PI / 2

/** Level ground; with `gap` a trunk lies across the way that leaves so many metres below it. */
const scene = (gap?: number) => {
  const world = new PhysicsWorld()
  world.addGround(() => 0, { minX: X - 12, maxX: X + 12, minZ: Z - 12, maxZ: Z + 12 }, 0.5)
  const r = 0.2
  if (gap !== undefined) world.addCapsule({ x: X + 2, y: gap + r, z: Z - 3 }, { x: X + 2, y: gap + r, z: Z + 3 }, r, { type: 'wood' })
  world.step()
  const player = new Player(world, X, Z, () => 0)
  const move = (seconds: number, intent: Partial<MoveIntent> = {}, seen: (eyes: number) => void = () => {}, bent: (time: number) => number = () => 0) => {
    for (let t = 0; t < seconds; t += STEP) {
      player.step({ ...IDLE, yaw: EAST, ...intent }, STEP, { waterDepth: 0, load: 1, bent: bent(t) })
      world.step()
      seen(player.eye(1).y - player.feet.y)
    }
  }
  move(0.3)
  return { player, move }
}
const speed = (intent: Partial<MoveIntent>): number => {
  const { player, move } = scene()
  move(1.5, { forward: 1, ...intent })
  return player.speed
}

describe('pace', () => {
  it('Shift walks slowly, a double tap runs, and slow wins over fast', () => {
    const [slow, walk, run] = [speed({ slow: true }), speed({}), speed({ run: true })]
    expect(slow).toBeGreaterThan(0.6)
    expect(slow).toBeLessThan(walk * 0.6)
    expect(run).toBeGreaterThan(walk * 1.5)
    expect(speed({ slow: true, run: true })).toBeCloseTo(slow, 2)
  })

  it('crouching is slow too, whatever else is held', () => {
    expect(speed({ crouch: true })).toBeLessThan(speed({}) * 0.6)
    expect(speed({ crouch: true, run: true })).toBeCloseTo(speed({ crouch: true }), 2)
  })

  it('tells how loud the steps are', () => {
    const { player, move } = scene()
    const paceOf = (intent: Partial<MoveIntent>) => { move(0.1, { forward: 1, ...intent }); return player.pace }
    expect([paceOf({}), paceOf({ slow: true }), paceOf({ run: true }), paceOf({ crouch: true, run: true })]).toEqual(['walk', 'quiet', 'run', 'quiet'])
  })

  it('a double tap counts only when it is quick, and only while the key stays down', () => {
    const tap = new DoubleTap()
    tap.press(1000)
    expect(tap.active).toBe(false)
    tap.release()
    tap.press(1200)
    expect(tap.active).toBe(true)
    tap.release()
    expect(tap.active).toBe(false)
    tap.press(2500)
    expect(tap.active).toBe(false)
  })
})

describe('crouching', () => {
  it('lowers the eyes smoothly and brings them back up, with the feet on the ground', () => {
    const { player, move } = scene()
    const heights: number[] = []
    const watch = (height: number): void => { heights.push(height) }
    move(0.1, {}, watch)
    const standing = heights.at(-1)!
    move(0.8, { crouch: true }, watch)
    expect(player.isCrouching).toBe(true)
    expect(heights.at(-1)!).toBeLessThan(standing * 0.6)
    move(0.8, {}, watch)
    expect(player.isCrouching).toBe(false)
    expect(heights.at(-1)!).toBeCloseTo(standing, 2)
    const jumps = heights.slice(1).map((height, i) => Math.abs(height - heights[i]!))
    expect(Math.max(...jumps)).toBeLessThan(0.16)
    expect(player.feet.y).toBeCloseTo(0, 1)
    expect(Math.hypot(player.feet.x - X, player.feet.z - Z)).toBeLessThan(0.01)
  })

  it('of somebody who is bent down already takes the head no lower than crouching or bending alone', () => {
    // Bent down for something on the ground, and then upright again with it.
    for (const bend of [0.3, 0.6, 0.83]) for (const late of [0.3, 0.6, 0.8]) {
      const { move } = scene()
      const bent = (time: number): number => bend * Math.min(1, Math.max(0, (time + late) / 0.3)) * Math.min(1, Math.max(0, (1.2 - time - late) / 0.4))
      move(late, {}, () => {}, (time) => bent(time - late))
      let [lowest, time] = [Infinity, 0]
      move(1.5, { crouch: true }, (eyes) => { lowest = Math.min(lowest, eyes - bent(time)); time += STEP }, bent)
      expect(lowest, `${bend} m, crouches after ${late} s`).toBeGreaterThan(Math.min(0.86, 1.64 - bend) - 0.06)
      expect(lowest, `${bend} m, crouches after ${late} s`).toBeLessThan(0.87)
    }
  })

  it('fits below a trunk that stops the upright player', () => {
    const upright = scene(1.15)
    upright.move(4, { forward: 1 })
    expect(upright.player.feet.x).toBeLessThan(X + 1.8)
    const low = scene(1.15)
    low.move(5, { forward: 1, crouch: true })
    expect(low.player.feet.x).toBeGreaterThan(X + 3)
  })

  it('stays down below a trunk until there is room to stand up', () => {
    const { player, move } = scene(1.15)
    while (player.feet.x < X + 2) move(STEP, { forward: 1, crouch: true })
    move(0.5)
    expect(player.isCrouching).toBe(true)
    move(0.2, { jump: true })
    expect(player.feet.y).toBeLessThan(0.1)
    move(2, { forward: 1 })
    expect(player.feet.x).toBeGreaterThan(X + 2.5)
    expect(player.isCrouching).toBe(false)
  })

  it('does not climb while crouched', () => {
    const { player, move } = scene(0.4)
    move(2, { forward: 1, crouch: true })
    expect(player.climbable(EAST)).toBe(false)
    expect(player.feet.x).toBeLessThan(X + 1.8)
    move(3, { forward: 1 })
    expect(player.feet.x).toBeGreaterThan(X + 2.5)
  })
})
