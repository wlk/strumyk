import { beforeAll, describe, expect, it } from 'vitest'
import { length, quatFromYaw, rotate, scale, sub, turnBetween, vec3, type Vec3 } from '../src/core/math'
import { loadRapier, PhysicsWorld, STEP } from '../src/physics/physicsWorld'
import { findSeat } from '../src/player/seats'
import type { Seat } from '../src/player/sitting'
import { SHIN, SIDES, THIGH, type Bone, type FigurePose } from '../src/player/skeleton'
import { ahead, DECK, deck, deckOnBearers, edgeScene, slab, type Standing } from './edgeScene'
import { EAST, solePoints, START, type Moment } from './walkScene'

beforeAll(loadRapier)

const always = (): boolean => true
const place = (pose: FigurePose, bone: Bone): Vec3 => pose.get(bone)!.position

const EDGES: readonly (readonly [string, Standing])[] = [
  ['the end of a deck', { build: deck(0.4), at: DECK }],
  ['the side of a deck', { build: deck(0.4, true), at: DECK }],
  ['a deck, with the end of a bearer between the legs', { build: deckOnBearers(0.4, 0), at: DECK }],
  ['a deck, with the end of a bearer below one knee', { build: deckOnBearers(0.4, 0.12), at: DECK }],
  ['the edge of a stone', { build: slab(0.35, 0.9), at: 0.9 }],
  ['a step', { build: slab(0.3, 0.4), at: 0.4 }],
  ['a thick trunk', { build: (world) => world.addCapsule(vec3(START.x, 0.5, START.z - 2), vec3(START.x, 0.5, START.z + 2), 0.3, { type: 'wood' }), at: 0.8 }],
  ['a trunk that is just thick enough', { build: (world) => world.addCapsule(vec3(START.x, 0.8, START.z - 2), vec3(START.x, 0.8, START.z + 2), 0.12, { type: 'wood' }), at: 0.92 }],
]
const BANKS: readonly (readonly [string, Standing])[] = [
  ['a level bank', { bank: always }],
  ['a gentle slope', { groundAt: (at) => -0.2 * at, bank: always }],
  ['a steep bank', { groundAt: (at) => -0.5 * at, bank: always }],
  ['the ledge of a bank', { groundAt: (at) => (at > 0.5 ? -0.5 : 0), bank: always }],
]

describe('a seat where somebody stands', () => {
  it.each(EDGES)('is on %s ahead of them, with the legs over it', (_, standing) => {
    const { find, player } = edgeScene(standing)
    const seat = find()!
    expect(seat).not.toBeNull()
    expect(Math.abs(turnBetween(seat.yaw, EAST))).toBeLessThan(0.1)
    expect(Math.abs(seat.top.y - player.feet.y)).toBeLessThan(0.06)
    expect(seat.boots.y).toBeLessThan(seat.top.y - 0.35)
    expect(ahead(seat.boots) - ahead(seat.top)).toBeGreaterThan(0.4)
    expect(seat.onGround).toBe(false)
  })

  it('is nowhere in the middle of a deck, though there are gaps between its poles', () => {
    for (let n = 0; n < 12; n++) {
      const { world } = edgeScene({ build: deck(1.6 + n * 0.017), at: DECK })
      expect(findSeat(world, vec3(START.x, DECK, START.z), EAST), `${n}`).toBeNull()
    }
  })

  it('is found from every place near the edge, also at a slant, and is square to it', () => {
    for (const far of [0.1, 0.25, 0.4, 0.6]) for (const askew of [-0.5, 0, 0.5]) {
      const seat = edgeScene({ build: deck(far), at: DECK }).find(EAST + askew)
      expect(seat, `${far} m, ${askew}`).not.toBeNull()
      expect(Math.abs(turnBetween(seat!.yaw, EAST)), `${far} m, ${askew}`).toBeLessThan(0.12)
      expect(ahead(seat!.top), `${far} m, ${askew}`).toBeLessThan(far - 0.1)
    }
  })

  it('is found all along the end of a deck, wherever its bearers are, and also above a gap between its poles', () => {
    for (let aside = -0.4; aside < 0.85; aside += 0.1) for (const far of [0.4, 0.42, 0.44, 0.46, 0.48]) {
      const { world } = edgeScene({ build: deckOnBearers(far, aside), at: DECK })
      const seat = findSeat(world, vec3(START.x, DECK, START.z), EAST)
      expect(seat, `${aside.toFixed(1)}, ${far}`).not.toBeNull()
      expect(Math.abs(turnBetween(seat!.yaw, EAST)), `${aside.toFixed(1)}, ${far}`).toBeLessThan(0.12)
      expect(ahead(seat!.top), `${aside.toFixed(1)}, ${far}`).toBeLessThan(far - 0.1)
    }
  })

  it('is above ice as well, however far below the edge that lies', () => {
    const { world } = edgeScene({ build: deck(0.4), at: DECK })
    for (const below of [0.45, 0.7, 0.9]) {
      const seat = findSeat(world, vec3(START.x, DECK, START.z), EAST, (x) => (x > START.x + 0.4 ? DECK - below : null))
      expect(seat, `${below} m`).not.toBeNull()
      // The boots stand on it, or hang above it.
      expect(seat!.boots.y, `${below} m`).toBeGreaterThan(DECK - below - 0.01)
    }
  })

  it('is not where a rail would be in front of the chest', () => {
    const rail = (world: PhysicsWorld): void => {
      deck(0.4)(world)
      for (const up of [0.52, 0.94]) world.addCapsule(vec3(START.x + 0.42, DECK + up, START.z - 2), vec3(START.x + 0.42, DECK + up, START.z + 2), 0.032, { type: 'wood' })
    }
    expect(edgeScene({ build: rail, at: DECK }).find()).toBeNull()
  })

  it('is not on the edge behind the back', () => { expect(edgeScene({ build: deck(0.4), at: DECK }).find(EAST + Math.PI)).toBeNull() })

  it('gives way to a seat that they look at', () => {
    const wall = (world: PhysicsWorld): void => {
      slab(1.2, 0.5)(world)
      world.addRuins([{ center: vec3(START.x + 0.95, 0.75, START.z), half: vec3(0.25, 0.25, 1), rotation: quatFromYaw(0), material: 'stone', part: 'wall' }])
    }
    expect(edgeScene({ build: wall, at: 0.5 }).find()!.top.y).toBeCloseTo(1, 1)
  })
})

describe('the ground of a bank', () => {
  it.each(BANKS)('is a seat on %s, with the boots ahead', (_, standing) => {
    const { find, heightAt, gapBelow, depthOf } = edgeScene(standing)
    const seat = find()!
    expect(seat).not.toBeNull()
    expect(seat.onGround).toBe(true)
    expect(Math.abs(turnBetween(seat.yaw, EAST))).toBeLessThan(0.1)
    expect(Math.abs(seat.top.y - heightAt(seat.top.x))).toBeLessThan(0.03)
    expect(gapBelow(seat.boots)).toBeLessThan(0.03)
    expect(depthOf(seat.boots)).toBeLessThan(0.03)
    expect(length(sub(seat.boots, seat.top))).toBeLessThan(THIGH + SHIN)
  })

  it('is none where there is no water to look at', () => {
    for (const [name, standing] of BANKS) {
      const { find } = edgeScene({ ...standing, bank: () => false })
      expect(find(), name).toBeNull()
    }
  })
  it.each([
    ['uphill', { groundAt: (at: number) => 0.3 * at }],
    ['a slope that nobody keeps their seat on', { groundAt: (at: number) => -0.95 * at }],
    ['right in front of a tree', { build: (world: PhysicsWorld) => world.addCapsule(vec3(START.x + 0.35, -1, START.z), vec3(START.x + 0.35, 8, START.z), 0.12, { type: 'tree', id: 1 }) }],
    ['right behind the back a tree', { build: (world: PhysicsWorld) => world.addCapsule(vec3(START.x - 0.36, -1, START.z), vec3(START.x - 0.36, 8, START.z), 0.15, { type: 'tree', id: 1 }) }],
  ] as const)('is none %s', (_, standing) => { expect(edgeScene({ ...standing, bank: always }).find()).toBeNull() })

  it('is none on ice', () => {
    const { world, player } = edgeScene({ bank: always })
    expect(findSeat(world, player.feet, EAST, () => player.feet.y, { bank: always })).toBeNull()
  })
  it('is offered when the trunk ahead does not suit them', () => {
    const { world, player } = edgeScene({ build: (into) => into.addCapsule(vec3(START.x + 0.95, 0.27, START.z - 2), vec3(START.x + 0.95, 0.27, START.z + 2), 0.18, { type: 'wood' }) })
    const find = (suits: (seat: Seat) => boolean): Seat | null => findSeat(world, player.feet, EAST, undefined, { bank: always, suits })
    expect(find(always)!.onGround).toBe(false)
    expect(find((seat) => seat.onGround)!.onGround).toBe(true)
    expect(find(() => false)).toBeNull()
  })
  it('gives way to a trunk, also to one behind the back', () => {
    for (const away of [0.7, -0.55]) {
      const { find } = edgeScene({ bank: always, build: (world) => world.addCapsule(vec3(START.x + away, 0.27, START.z - 2), vec3(START.x + away, 0.27, START.z + 2), 0.18, { type: 'wood' }) })
      expect(find()!.onGround, `${away}`).toBe(false)
    }
  })
})

describe.each([...EDGES, ...BANKS])('on %s', (_, standing) => {
  it('the hips come to rest on it, with the eyes above them and the legs ahead', () => {
    const { sit, go, depthOf } = edgeScene(standing)
    const seat = sit(3)
    const { pose, eye } = go(0.1)
    const hips = place(pose, 'pelvis')
    expect(hips.y - seat.top.y).toBeGreaterThan(0.08)
    expect(hips.y - seat.top.y).toBeLessThan(0.15)
    expect(eye.y - seat.top.y).toBeGreaterThan(0.76)
    expect(eye.y - seat.top.y).toBeLessThan(0.88)
    for (const side of SIDES) {
      const [knee, ankle] = [place(pose, `${side}:shin`), place(pose, `${side}:foot`)]
      expect(ahead(knee) - ahead(hips), side).toBeGreaterThan(0.2)
      expect(length(sub(ankle, hips)), side).toBeLessThan(THIGH + SHIN + 0.05)
      expect(rotate(pose.get(`${side}:thigh`)!.rotation, vec3(0, 0, -1)).y, side).toBeGreaterThan(0.45)
      for (const point of [knee, ankle, ...solePoints({ pose }, side)]) expect(depthOf(point), side).toBeLessThan(0.025)
      expect(depthOf(place(pose, `${side}:hand`)), side).toBe(0)
    }
  })

  it('they never go through anything on the way down and up again, and end where they began', () => {
    const { player, sit, rise, depthOf } = edgeScene(standing)
    const before = player.feet
    const outside = ({ pose, eye, time }: Moment): void => {
      expect(depthOf(eye), `eyes at ${time.toFixed(2)}`).toBe(0)
      expect(depthOf(place(pose, 'pelvis')), `hips at ${time.toFixed(2)}`).toBe(0)
      for (const side of SIDES) for (const bone of ['shin', 'foot'] as const) expect(depthOf(place(pose, `${side}:${bone}`)), `${side} ${bone} at ${time.toFixed(2)}`).toBeLessThan(0.02)
    }
    sit(2, outside)
    const { eye } = rise(1.6, outside)
    expect(player.isSitting).toBe(false)
    expect(length(sub(player.feet, before))).toBeLessThan(0.02)
    expect(eye.y - player.feet.y).toBeCloseTo(1.64, 1)
  })

  it('it goes smoothly', () => {
    const { sit, rise } = edgeScene(standing)
    let [before, speed, last]: [Vec3 | null, Vec3 | null, FigurePose | null] = [null, null, null]
    const watch = ({ eye, pose, time }: Moment): void => {
      if (before) {
        const now = scale(sub(eye, before), 1 / STEP)
        expect(length(now), `eyes at ${time.toFixed(2)}`).toBeLessThan(2.4)
        if (speed) expect(length(sub(now, speed)), `eyes at ${time.toFixed(2)}`).toBeLessThan(0.45)
        speed = now
      }
      for (const [bone, most] of [['pelvis', 2.6], ['chest', 2.6], ['left:shin', 5], ['right:shin', 5], ['left:foot', 6], ['right:foot', 6], ['left:hand', 6], ['right:hand', 6]] as const) {
        if (last) expect(length(sub(place(pose, bone), place(last, bone))) / STEP, `${bone} at ${time.toFixed(2)}`).toBeLessThan(most)
      }
      before = eye
      last = pose
    }
    sit(2, watch)
    rise(1.6, watch)
  })

  it('a step makes them stand up', () => {
    const { player, sit, go } = edgeScene(standing)
    const before = player.feet
    sit(2)
    go(0.1, { forward: -1 })
    go(1)
    expect(player.isSitting).toBe(false)
    expect(length(sub(player.feet, before))).toBeLessThan(0.1)
  })
})
