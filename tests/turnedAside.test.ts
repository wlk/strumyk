import { beforeAll, describe, expect, it } from 'vitest'
import { add, distance, length, scale, sub, vec3, type Vec3 } from '../src/core/math'
import { loadRapier, PhysicsWorld, STEP } from '../src/physics/physicsWorld'
import { IDLE, Player, type MoveIntent } from '../src/player/player'
import { BODY, SIDES, type FigurePose, type Side } from '../src/player/skeleton'
import { stepLength } from '../src/player/sway'
import { rangeAt } from '../src/world/land/range'
import { streamDistance } from '../src/world/stream'
import { terrainHeight } from '../src/world/terrain'
import { trunkPieces } from '../src/world/treeShapes'
import { place } from './bones'
import { startSession } from './session'
import { EAST, START, walkScene } from './walkScene'

beforeAll(loadRapier)

const level = ({ x, z }: Vec3): Vec3 => vec3(x, 0, z)
const WALKS = [['walks', { forward: 1 }], ['runs', { forward: 1, run: true }]] as const

describe.each(WALKS)('somebody who %s', (_, walk) => {
  /** A long wall beside the player, who walks toward it with this angle between them and the wall. */
  const alongWall = (degrees: number) => {
    const scene = walkScene({ build: (world) => world.addCapsule(vec3(START.x - 30, 0.9, START.z + 1), vec3(START.x + 30, 0.9, START.z + 1), 0.6, { type: 'stone' }) })
    scene.look.yaw = EAST - (degrees * Math.PI) / 180
    return scene
  }

  it.each([20, 45, 70])('is as fast as reported along a wall that turns them aside by %i degrees', (degrees) => {
    const scene = alongWall(degrees)
    scene.go(1.5, walk)
    const before = scene.player.feet
    let reported = vec3(0, 0, 0)
    scene.go(1, walk, () => { reported = add(reported, scale(scene.player.motion, STEP)) })
    expect(distance(level(reported), level(sub(scene.player.feet, before)))).toBeLessThan(0.05)
  })

  it.each([20, 45, 70])('sets the feet below the body, and not where they look, along a wall that turns them aside by %i degrees', (degrees) => {
    const scene = alongWall(degrees)
    scene.go(1.5, walk)
    const places: Vec3[] = []
    scene.go(1.5, walk, ({ pose }) => { places.push(...SIDES.map((side) => sub(place(pose, `${side}:foot`), scene.player.feet))) })
    // The wall leads along x.
    expect(Math.max(...places.map(({ z }) => Math.abs(z)))).toBeLessThan(0.25)
    expect(Math.max(...places.map(({ x }) => x))).toBeGreaterThan(0.1)
    // Slowly along the wall the steps are short: the hips are turned all the way along it, and no foot is set aslant behind the other.
    expect(Math.min(...places.map(({ x }) => x))).toBeLessThan(-0.25)
  })

  // The controller of the physics stands still for a single step there now and then.
  it.each([20, 45])('does not stumble along a wall that turns them aside by %i degrees', (degrees) => {
    const scene = alongWall(degrees)
    const { pose } = scene.go(1.5, walk)
    const from = scene.player.feet
    const toes = (now: FigurePose, side: Side): Vec3 => place(now, `${side}:toes`)
    let before = pose
    const stood = new Map<Side, readonly Vec3[]>(SIDES.map((side) => [side, []]))
    scene.go(2.5, walk, (moment) => {
      for (const side of SIDES) {
        const [at, places] = [toes(moment.pose, side), stood.get(side)!]
        const isStill = distance(at, toes(before, side)) < 0.05 * STEP
        if (isStill && places.every((other) => distance(at, other) > 0.1)) stood.set(side, [...places, at])
      }
      before = moment.pose
    })
    const two = 2 * stepLength(distance(scene.player.feet, from) / 2.5)
    for (const places of stood.values()) {
      expect(places.length).toBeGreaterThan(2)
      places.slice(1).forEach((at, i) => expect(distance(at, places[i]!) / two).toBeGreaterThan(0.85))
    }
  })

  it.each([['lets go of the keys', {}, 0.05], ['turns back', { forward: -1 }, 0.3]] as const)('is as fast as reported when a wall has stopped them and the player %s', (_, then, late) => {
    const scene = alongWall(90)
    scene.go(1.5, walk)
    let before = scene.player.feet
    scene.go(0.4, then, ({ time }) => {
      const { feet, motion } = scene.player
      const real = scale(level(sub(feet, before)), 1 / STEP)
      expect(distance(level(motion), real), `${time.toFixed(2)} s later`).toBeLessThan(late)
      expect(length(level(motion)), `${time.toFixed(2)} s later`).toBeLessThan(length(real) + 0.05)
      before = feet
    })
  })

  it.each([0, 0.1, 0.2, 0.3])('stands on both feet in front of a wall that stops them, and still wants to go on (%s s later)', (late) => {
    const scene = alongWall(90)
    scene.go(late, { forward: -1, slow: true })
    const { pose } = scene.go(1.5, walk)
    expect(scene.player.speed).toBeLessThan(0.05)
    for (const side of SIDES) {
      const [foot, { feet }] = [place(pose, `${side}:foot`), scene.player]
      expect(distance(level(foot), level(feet)), side).toBeLessThan(0.25)
      expect(foot.y, side).toBeCloseTo(BODY.ankle, 2)
    }
    // Now and then one of them makes a small step, but nobody marches on the spot.
    let moving = 0
    let before = pose
    scene.go(2, walk, (moment) => {
      if (SIDES.some((side) => distance(place(moment.pose, `${side}:foot`), place(before, `${side}:foot`)) > 0.05 * STEP)) moving += STEP
      before = moment.pose
    })
    expect(moving).toBeLessThan(0.35)
  })
})

it.each(['is stopped by a tree', 'jumps'])('the view of a runner who %s does not jolt', async (what) => {
  const { sim, run } = await startSession({ season: 'summer', weather: 'clear' })
  // A thick trunk: around a thin one the runner would slide.
  const tree = sim.layout.trees.find((one) => one.x > 55 && one.x < 120 && streamDistance(one.x, one.z) > 3 && streamDistance(one.x, one.z) < 7
    && Math.hypot(one.leanX, one.leanZ) < 0.05 && (trunkPieces(one)[0]?.radius ?? 0) > 0.2)!
  for (let from = 3; from < 4.3; from += 0.2) {
    sim.teleport(tree.x - from - 5, tree.z)
    run(0.2)
    sim.teleport(tree.x - from, tree.z)
    const seen: Vec3[] = []
    let inTheAir = 0
    for (let t = 0; t < 1.6; t += STEP) {
      run(STEP / 2, { forward: 1, run: true, yaw: EAST, jump: what === 'jumps' && t > 0.4 && t < 0.42 })
      const { aside, up } = sim.swayAt(1)
      seen.push(vec3(aside, up, 0))
      if (!sim.player.isGrounded) inTheAir += STEP
    }
    if (what === 'jumps') expect(inTheAir).toBeGreaterThan(0.4)
    else expect(sim.player.speed).toBeLessThan(1)
    // Metres per step.
    seen.slice(2).forEach((at, i) => expect(distance(sub(at, seen[i + 1]!), sub(seen[i + 1]!, seen[i]!)), `${from.toFixed(1)} m before the tree, after ${(i * STEP).toFixed(2)} s`).toBeLessThan(0.01))
  }
})

it('somebody who is kept in the forest is as fast as reported', () => {
  const world = new PhysicsWorld()
  world.addGround(terrainHeight, { minX: 155, maxX: 185, minZ: 25, maxZ: 48 }, 0.5)
  world.step()
  const player = new Player(world, 174, rangeAt(174, 1) - 0.5)
  const walk = (intent: Partial<MoveIntent>, seconds: number, seen: (before: Vec3) => void = () => undefined): void => {
    for (let t = 0; t < seconds; t += STEP) {
      const before = player.feet
      player.step({ ...IDLE, ...intent }, STEP)
      world.step()
      seen(before)
    }
  }
  walk({ forward: 1, yaw: -3.84, run: true }, 0.5)
  walk({ forward: 1, yaw: -3.84, run: true }, 1, (before) => {
    expect(player.atLimit).toBe(true)
    expect(player.feet.z).toBeLessThan(rangeAt(player.feet.x, 1) + 0.05)
    expect(distance(level(player.motion), scale(level(sub(player.feet, before)), 1 / STEP))).toBeLessThan(0.6)
  })
})
