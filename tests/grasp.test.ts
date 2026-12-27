import { beforeAll, describe, expect, it } from 'vitest'
import { cross, dot, length, normalize, quatFromAxis, quatFromYaw, quatMultiply, rotate, scale, sub, vec3, type Quat, type Vec3 } from '../src/core/math'
import { loadRapier, PhysicsWorld, type Item } from '../src/physics/physicsWorld'
import { carriedBy } from '../src/player/carrying'
import { graspOf, onThing } from '../src/player/grasp'
import { TWO_HANDED } from '../src/player/grips'
import type { HandPose } from '../src/player/handPose'
import { SIDES, type Side } from '../src/player/skeleton'
import { facingOf, palmPoints, rockSurface, type Surface } from '../src/player/touch'
import { ITEM_SHAPES } from '../src/world/itemShapes'
import { fingerEnds } from './handScene'

beforeAll(loadRapier)

const LEVEL: Quat = { x: 0, y: 0, z: 0, w: 1 }
const DOWN_AHEAD = normalize(vec3(-0.1, -0.8, -0.6))
const ASKEW = quatMultiply(quatFromYaw(0.7), quatFromAxis(normalize(vec3(1, 0, 1)), 0.5))
/** Way through one hand on a thing: 0 on the ground, 1 carried. */
const WAY = [0, 0.1, 0.25, 0.4, 0.5, 0.65, 0.8, 1]

const rock = (variant: number, size: number, lain = LEVEL): Item =>
  new PhysicsWorld().addItem({ id: 1, kind: 'rock', variant, scale: size }, vec3(0, 0, 0), lain)

const handsFor = (item: Item): readonly Side[] => (item.mass > TWO_HANDED ? SIDES : ['right'])
/** Hands on something that lies in front of the feet the way it will be carried. */
const grasped = (item: Item, lain = LEVEL) => graspOf(item, { lain, held: lain, reach: DOWN_AHEAD, hands: handsFor(item), ...carriedBy(item, handsFor(item)) })
/** Room between the glove and the thing at every joint. */
const gaps = (side: Side, hand: HandPose, surface: Surface) => fingerEnds(side, hand).map(({ finger, joint, at, glove }) => ({ finger, joint, gap: surface(at) - glove }))

/** Slabs are held by their edges, so palms look up less, and small ones have less room for fingers. */
const isFlat = ({ shape }: Item): boolean => shape.kind === 'rock' && shape.radii.y < 0.45 * Math.min(shape.radii.x, shape.radii.z)

describe('hands on a stone', () => {
  const stones = ITEM_SHAPES.rock.flatMap((shape, variant) => (shape.kind === 'rock' ? [0.55, 0.8, 1.2, 1.6].map((size) => ({ shape, variant, size })) : []))

  it('lie on its surface with palm and fingers, all the way from the ground to where it is carried', () => {
    for (const { shape, variant, size } of stones) for (const lain of [LEVEL, ASKEW]) {
      const item = rock(variant, size, lain)
      const surface = rockSurface(shape, size)
      const grasp = grasped(item, lain)
      for (const lifted of WAY) for (const side of SIDES) {
        const hand = grasp(lifted)[side]
        const name = `stone ${variant} x${size}, ${side}, lifted ${lifted}`
        if (!hand) { expect(side === 'left' && item.mass <= TWO_HANDED, name).toBe(true); continue }
        const palm = palmPoints(side, hand).map(surface)
        expect(Math.min(...palm), name).toBeLessThan(0.006)
        expect(Math.min(...palm), name).toBeGreaterThan(-0.008)
        const fingers = gaps(side, hand, surface)
        // Nothing goes through the stone, and most fingers lie on it with some part. While the hand slides on, a thumb may cut an edge.
        expect(Math.min(...fingers.map(({ gap }) => gap)), name).toBeGreaterThan(lifted === 0 || lifted === 1 ? -0.01 : -0.02)
        const touching = [0, 1, 2, 3, 4].filter((n) => fingers.some(({ finger, gap }) => finger === n && gap < 0.008))
        expect(touching.length, name).toBeGreaterThanOrEqual(isFlat(item) ? 3 : 4)
      }
    }
  })

  it('look for the flat sides', () => {
    // How far the palm is from lying flat, compared with one that takes the first place that comes.
    const steep = stones.map(({ shape, variant, size }) => {
      const hand = grasped(rock(variant, size))(1).right!
      return Math.max(...palmPoints('right', hand).map(rockSurface(shape, size)))
    })
    expect(steep.reduce((sum, gap) => sum + gap, 0) / steep.length).toBeLessThan(0.02)
  })

  it('a light one takes the right hand, a heavy one both, from opposite sides', () => {
    const light = grasped(rock(0, 0.65))(1)
    expect(light.left).toBeNull()
    expect(facingOf('right', light.right!).x).toBeLessThan(-0.4)
    const heavy = grasped(rock(0, 1.3))
    for (const lifted of WAY) {
      const { left, right } = heavy(lifted)
      expect(left!.position.x).toBeLessThan(right!.position.x - 0.15)
      expect(dot(facingOf('left', left!), facingOf('right', right!))).toBeLessThan(-0.05)
    }
  })

  it('come from the side while it lies, and carry its weight from below when it is lifted', () => {
    for (const { variant, size } of stones) for (const lain of [LEVEL, ASKEW]) {
      const item = rock(variant, size, lain)
      const [first, last] = [grasped(item, lain)(0), grasped(item, lain)(1)]
      const at = { position: vec3(0, 0, 0), rotation: lain }
      for (const side of handsFor(item)) {
        const [taking, carrying] = [onThing(first, at)[side]!, onThing(last, at)[side]!]
        const name = `stone ${variant} x${size}, ${side}`
        // One hand has to be further below it than two, which also press from both sides.
        expect(facingOf(side, carrying).y, name).toBeGreaterThan(isFlat(item) ? 0.08 : item.mass > TWO_HANDED ? 0.15 : 0.25)
        expect(facingOf(side, taking).y, name).toBeLessThan(isFlat(item) ? 0.65 : 0.55)
        // Fingers point away from the arm, never back to it.
        expect(rotate(taking.rotation, vec3(0, -1, 0)).z, name).toBeLessThan(isFlat(item) ? 0.2 : 0.1)
        expect(rotate(carrying.rotation, vec3(0, -1, 0)).z, name).toBeLessThan(-0.2)
      }
    }
  })
})

describe('a hand on a stick', () => {
  const stick = (variant: number, lain: Quat) => new PhysicsWorld().addItem({ id: 1, kind: 'stick', variant, scale: 1 }, vec3(0, 0, 0), lain)

  it('encloses the wood, wherever its ends point', () => {
    for (const variant of [0, 1, 2]) for (let turn = 0; turn < 2 * Math.PI; turn += 0.5) {
      const lain = quatFromYaw(turn)
      const item = stick(variant, lain)
      if (item.shape.kind === 'rock') throw new Error('Not a stick')
      const nodes = item.shape.limbs[0]!
      const grasp = grasped(item, lain)
      for (const lifted of WAY) {
        const hand = grasp(lifted).right!
        const name = `stick ${variant} turned ${turn}, lifted ${lifted}`
        // The wood below the hand, as a straight piece.
        const near = [...nodes].sort((a, b) => length(sub(a, hand.position)) - length(sub(b, hand.position))).slice(0, 2)
        const axis = normalize(sub(near[1]!, near[0]!))
        const from = (point: Vec3) => length(cross(sub(point, near[0]!), axis))
        const wood = (near[0]!.r + near[1]!.r) / 2
        const ends = gaps('right', hand, (point) => from(point) - wood)
        expect(Math.min(...ends.map(({ gap }) => gap)), name).toBeGreaterThan(-0.015)
        for (const n of [1, 2, 3]) expect(Math.min(...ends.filter(({ finger }) => finger === n).map(({ gap }) => gap)), name).toBeLessThan(0.012)
        // Finger tips and palm are on different sides of the wood.
        const tip = fingerEnds('right', hand).find(({ finger, joint }) => finger === 2 && joint === 1)!.at
        const beside = (point: Vec3) => { const way = sub(point, near[0]!); return normalize(sub(way, scale(axis, dot(way, axis)))) }
        expect(dot(beside(tip), beside(palmPoints('right', hand)[3]!)), name).toBeLessThan(0.3)
      }
    }
  })

  it('comes from above, with the thumb ahead or toward the middle of the body', () => {
    for (let turn = 0; turn < 2 * Math.PI; turn += 0.4) {
      const lain = quatFromYaw(turn)
      const hand = onThing(grasped(stick(0, lain), lain)(0), { position: vec3(0, 0, 0), rotation: lain }).right!
      expect(facingOf('right', hand).y, `turned ${turn}`).toBeLessThan(-0.5)
      const thumb = rotate(hand.rotation, vec3(0, 0, -1))
      expect(dot(thumb, normalize(vec3(-0.8, 0, -0.6))), `turned ${turn}`).toBeGreaterThan(-0.5)
    }
  })
})

it('hands stay where they are on a thing that moves and turns', () => {
  const grasp = grasped(rock(2, 1.3))(1)
  const at = { position: vec3(3, 1, -2), rotation: ASKEW }
  const there = onThing(grasp, at)
  for (const side of SIDES) {
    expect(length(sub(there[side]!.position, at.position))).toBeCloseTo(length(grasp[side]!.position), 6)
    expect(facingOf(side, there[side]!)).toEqual(expect.objectContaining({ x: expect.closeTo(rotate(ASKEW, facingOf(side, grasp[side]!)).x, 5) }))
  }
})
