import { beforeAll, describe, expect, it } from 'vitest'
import { length, normalize, quatFromYaw, quatInverse, rotate, sub, vec3, type Vec3 } from '../src/core/math'
import { loadRapier, PhysicsWorld, type Item } from '../src/physics/physicsWorld'
import { carriedBy } from '../src/player/carrying'
import { graspOf } from '../src/player/grasp'
import { palmPoints, rockSurface, type Surface } from '../src/player/touch'
import { VARIANTS } from '../src/world/kinds'
import { lumpOf } from '../src/world/shapes'
import { elbowIn, fingerEnds, handScene, heightIn, type Lying, type Picture } from './handScene'

beforeAll(loadRapier)

const FINDS: readonly Lying[] = (['bark', 'fungus', 'moss'] as const).flatMap((kind) =>
  Array.from({ length: VARIANTS[kind] }, (_, variant) => [0.4, 1.9].map((turn): Lying => ({ kind, variant, size: 1, at: vec3(0.05, 0.1, -0.75), turn: quatFromYaw(turn) }))).flat())
const nameOf = ({ kind, variant }: Lying): string => `${kind} ${variant}`
/** What is drawn: a slab is a row of thin strips with hardly any room between them. */
const surfaceOf = ({ shape, scale }: Item): Surface => {
  if (shape.kind === 'rock') return rockSurface(shape, scale)
  const nodes = shape.limbs.flat()
  return (point) => Math.min(...nodes.map((node) => length(sub(point, vec3(node.x * scale, node.y * scale, node.z * scale))) - node.r * scale))
}
/** Room between every finger and the thing that the right hand holds. */
const roomOf = (item: Item, { handling, at }: Picture): readonly number[] => {
  const [surface, back] = [surfaceOf(item), quatInverse(at.rotation)]
  const seen = (point: Vec3): Vec3 => rotate(back, sub(point, at.position))
  const ends = fingerEnds('right', handling.grips.right!)
  return [0, 1, 2, 3, 4].map((finger) => Math.min(...ends.filter((end) => end.finger === finger).map((end) => surface(seen(end.at)) - end.glove)))
}
const carry = (lying: Lying) => {
  const scene = handScene(lying)
  scene.hands.take(1, scene.item.body.translation())
  scene.go(1.9)
  scene.player.pitch = 0
  scene.go(0.6)
  return { ...scene, picture: scene.step() }
}

describe('bark, fungi and moss in the hand', () => {
  it('one hand takes them, and its fingers lie on them', () => {
    for (const lying of FINDS) {
      const { item, picture } = carry(lying)
      expect(picture.handling.grips.left, nameOf(lying)).toBeNull()
      const room = roomOf(item, picture)
      // Between the points of a strip the measured way to it is a little too long.
      expect(room.filter((gap) => gap < 0.03).length, `${nameOf(lying)}: ${room.map((gap) => gap.toFixed(3)).join(' ')}`).toBeGreaterThanOrEqual(3)
      expect(Math.min(...room), nameOf(lying)).toBeGreaterThan(-0.012)
    }
  })

  it('the hand lies on them and not in them, on the ground and lifted, however flat they are', () => {
    for (const lying of FINDS) {
      const lain = lying.turn!
      const item = new PhysicsWorld().addItem({ id: 1, kind: lying.kind, variant: lying.variant!, scale: 1 }, vec3(0, 0, 0), lain)
      const surface = rockSurface(lumpOf(item.shape)!, 1)
      const grasp = graspOf(item, { lain, held: lain, reach: normalize(vec3(-0.1, -0.8, -0.6)), hands: ['right'], ...carriedBy(item, ['right']) })
      for (const lifted of [0, 1]) {
        const hand = grasp(lifted).right!
        expect(Math.min(...palmPoints('right', hand).map(surface)), `palm on ${nameOf(lying)}, lifted ${lifted}`).toBeGreaterThan(-0.008)
        expect(Math.min(...fingerEnds('right', hand).map(({ at, glove }) => surface(at) - glove)), `fingers on ${nameOf(lying)}, lifted ${lifted}`).toBeGreaterThan(-0.01)
      }
    }
  })

  it('the arm is bent, and the thing is seen at the lower edge of the picture', () => {
    for (const lying of FINDS) {
      const { item, picture } = carry(lying)
      expect(elbowIn(picture.pose, 'right'), nameOf(lying)).toBeLessThan(150)
      expect(elbowIn(picture.pose, 'right'), nameOf(lying)).toBeGreaterThan(65)
      const height = heightIn(picture.view, item.body.translation())
      expect(height, nameOf(lying)).toBeGreaterThan(-1.1)
      expect(height, nameOf(lying)).toBeLessThan(-0.2)
    }
  })

  it('no part of them gets into the body', () => {
    for (const lying of FINDS) {
      const { item, picture } = carry(lying)
      const { shape, scale } = item
      const points = shape.kind === 'rock' ? [vec3(0, 0, shape.radii.x)] : shape.limbs.flat()
      const chest = picture.pose.get('chest')!.position
      for (const { x, y, z } of points) {
        const at = rotate(picture.at.rotation, vec3(x * scale, y * scale, z * scale))
        const [aside, back] = [picture.at.position.x + at.x - chest.x, picture.at.position.z + at.z - chest.z]
        // The jacket is 0.13 m deep in front of the spine, and 0.2 m wide on each side of it.
        expect(back < -0.13 || Math.abs(aside) > 0.2, `${nameOf(lying)}: ${aside.toFixed(2)}, ${back.toFixed(2)}`).toBe(true)
      }
    }
  })
})
