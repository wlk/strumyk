import { beforeAll, describe, expect, it } from 'vitest'
import { length, sub, vec3, type Quat, type Vec3 } from '../src/core/math'
import { between, createRandom, pick, type Random } from '../src/core/random'
import { postureOf } from '../src/game/companionPosture'
import { Companions } from '../src/game/companions'
import { encode, parse } from '../src/game/shared/messages'
import { PACES } from '../src/game/shared/poseMessage'
import type { HandDoing, WalkerPose } from '../src/game/walkerPose'
import { loadRapier, PhysicsWorld, STEP } from '../src/physics/physicsWorld'
import { poseOf } from '../src/physics/touching'
import { WALKED } from '../src/player/dirt'
import { Figure } from '../src/player/figure'
import type { FingerBends } from '../src/player/handPose'

beforeAll(loadRapier)

/** The one player there is, and the things that lie around. */
const SOMEBODY = 2
const THINGS = [1, 2, 3]
const LEVEL: Quat = { x: 0, y: 0, z: 0, w: 1 }

const somewhere = (random: Random, size: number): Vec3 => vec3(between(random, -size, size), between(random, -size, size), between(random, -size, size))
const anyTurn = (random: Random): Quat => {
  const [x, y, z, w] = [0, 0, 0, 0].map(() => between(random, -1, 1)) as [number, number, number, number]
  const size = Math.hypot(x, y, z, w)
  return { x: x / size, y: y / size, z: z / size, w: w / size }
}
const maybe = <T>(random: Random, make: () => T): T | null => (random() < 0.5 ? make() : null)
const anyHand = (random: Random): HandDoing => {
  const bend = (): readonly [number, number, number] => [between(random, -1, 3), between(random, -1, 3), between(random, -1, 3)]
  const fingers: FingerBends = [bend(), bend(), bend(), bend(), bend()]
  const elbow = somewhere(random, 1)
  return {
    on: maybe(random, () => pick(random, [...THINGS, 99])), what: Math.floor(random() * 3), reach: maybe(random, () => ({ hand: random(), body: random() })),
    grip: { position: somewhere(random, 6), rotation: anyTurn(random), fingers, ...(random() < 0.5 && { elbow }) },
  }
}
/** Whatever a message may say about a player, which is far more than anybody can do. */
const anyPose = (random: Random): WalkerPose => {
  const feet = { ...somewhere(random, 3), y: between(random, -1, 1) }
  const to = vec3(feet.x + between(random, -1, 1), feet.y + between(random, 0.05, 0.9), feet.z + between(random, -1, 1))
  const wood = somewhere(random, 2)
  return {
    feet, yaw: between(random, -3.1, 3.1), pitch: between(random, -1.6, 1.6), eyes: { ...somewhere(random, 2.5), y: between(random, 0, 2.4) }, motion: somewhere(random, 300), grounded: random() < 0.5,
    stride: { count: Math.floor(random() * 5), progress: random(), length: between(random, 0, 3) }, pace: pick(random, PACES),
    body: { crouch: random(), twist: between(random, -1.5, 1.5), drawn: random(), stoop: random(), load: between(random, 0, 300), onBlade: random() },
    lunge: maybe(random, () => ({ side: pick(random, ['left', 'right'] as const), by: somewhere(random, 1), both: somewhere(random, 1) })),
    climb: maybe(random, () => ({ from: feet, to, yaw: between(random, -3, 3), time: between(random, 0, 4), wood: maybe(random, () => ({ a: wood, b: vec3(wood.x + 2, wood.y, wood.z), radius: between(random, 0.02, 1) })) })),
    kick: maybe(random, () => ({
      side: pick(random, ['left', 'right'] as const), onto: somewhere(random, 3), walking: random() < 0.5, time: between(random, 0, 0.68), at: somewhere(random, 3),
      over: between(random, 0, 1), from: pick(random, ['along', 'above', 'behind', 'against'] as const), goesOn: random(), share: random(),
    })),
    hands: { left: maybe(random, () => anyHand(random)), right: maybe(random, () => anyHand(random)) },
    held: THINGS.filter(() => random() < 0.4).map((id) => ({ id, position: somewhere(random, 3), rotation: anyTurn(random) })), soil: 0, dirt: WALKED,
    seat: maybe(random, () => ({ yaw: between(random, -3.1, 3.1), share: random(), hangs: random() < 0.5 })),
  }
}

describe('players who say about themselves what nobody can do', () => {
  it('are drawn all the same: every joint is somewhere near them', () => {
    const world = new PhysicsWorld()
    world.addGround(() => 0, { minX: -12, maxX: 12, minZ: -12, maxZ: 12 }, 0.5)
    for (const id of THINGS) world.addItem({ id, kind: 'rock', variant: 0, scale: 1 }, vec3(id, 0.3, 0), LEVEL)
    const [random, companions, figure] = [createRandom(5), new Companions(world), new Figure()]
    let [clock, told] = [0, 0]
    for (let n = 0; n < 1500; n++) {
      clock += STEP
      if (random() < 0.3) {
        const message = parse(encode({ type: 'pose', pose: anyPose(random), ago: 0 }))
        if (message?.type === 'pose') { companions.receive(SOMEBODY, message.pose, clock); told++ }
      }
      companions.step(clock)
      world.step()
      const companion = companions.get(SOMEBODY)
      if (!companion) continue
      const posture = postureOf(companion, world, poseOf, random())
      for (const [bone, { position, rotation }] of figure.update(posture, STEP)) {
        expect([position.x, position.y, position.z, rotation.x, rotation.y, rotation.z, rotation.w].every(Number.isFinite), `${bone} after ${n} steps`).toBe(true)
        expect(length(sub(position, posture.feet)), `${bone} after ${n} steps`).toBeLessThan(12)
      }
    }
    expect(told).toBeGreaterThan(400)
  })

  it('are drawn in one piece, however fast they say they are', () => {
    const world = new PhysicsWorld()
    world.addGround(() => 0, { minX: -12, maxX: 12, minZ: -12, maxZ: 12 }, 0.5)
    const stands: WalkerPose = {
      ...anyPose(createRandom(1)), feet: vec3(0, 0, 0), eyes: vec3(0, 1.64, 0), pitch: 0, grounded: true, body: { crouch: 0, twist: 0, drawn: 0, stoop: 0, load: 0, onBlade: 0 },
      lunge: null, climb: null, kick: null, hands: { left: null, right: null }, held: [],
    }
    for (const way of [vec3(300, 0, 0), vec3(0, 0, -300), vec3(0, 300, 0), vec3(0, -300, 0)]) {
      const [companions, figure] = [new Companions(world), new Figure(SOMEBODY, 'hanging')]
      let farthest = 0
      for (let n = 0; n < 240; n++) {
        // They stop and rush off again five times a second.
        const message = parse(encode({ type: 'pose', pose: { ...stands, motion: Math.floor(n / 12) % 2 ? way : vec3(0, 0, 0) }, ago: 0 }))
        if (message?.type !== 'pose') throw new Error('A pose was refused')
        companions.receive(SOMEBODY, message.pose, n * STEP)
        companions.step(n * STEP)
        const posture = postureOf(companions.get(SOMEBODY)!, world, poseOf, 1)
        for (const { position } of figure.update(posture, STEP).values()) farthest = Math.max(farthest, length(sub(position, posture.feet)))
      }
      expect(farthest, `${way.x} ${way.y} ${way.z}`).toBeLessThan(2.4)
    }
  })

  it('move nothing that they do not carry', () => {
    const world = new PhysicsWorld()
    const [mine, theirs] = [1, 2].map((id) => world.addItem({ id, kind: 'rock', variant: 0, scale: 1 }, vec3(id, 5, 0), LEVEL))
    const companions = new Companions(world)
    world.setTaken(mine!, 'carried', SOMEBODY)
    world.setTaken(theirs!, 'carried', SOMEBODY + 1)
    const held = [1, 2].map((id) => ({ id, position: vec3(0, 1, 0), rotation: LEVEL }))
    companions.receive(SOMEBODY, { ...anyPose(createRandom(1)), held }, 0)
    companions.step(1)
    world.step()
    expect(mine!.body.translation().x).toBeCloseTo(0, 5)
    expect(theirs!.body.translation().x).toBeCloseTo(2, 5)
  })
})
