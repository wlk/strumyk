import { beforeAll, describe, expect, it } from 'vitest'
import { add, normalize, rotate, scale, sub, vec3, type Vec3 } from '../src/core/math'
import { loadRapier, PhysicsWorld, type Item } from '../src/physics/physicsWorld'
import { restsOn } from '../src/physics/support'
import { touchedByThing, type Pose } from '../src/physics/touching'
import { propOf } from '../src/player/propping'
import { ITEM_SHAPES } from '../src/world/itemShapes'
import type { ItemKind } from '../src/world/layout'

beforeAll(loadRapier)

const flat = () => 0
const EYES = 1.62
const HELD: Pose = { position: vec3(0.25, 1, -0.4), rotation: { x: 0, y: 0, z: 0, w: 1 } }

const scene = (kind: ItemKind, variant: number, pitch = -0.9) => {
  const world = new PhysicsWorld()
  world.addGround(flat, { minX: -6, maxX: 6, minZ: -6, maxZ: 6 }, 0.25)
  const item = world.addItem({ id: 1, kind, variant, scale: 1 }, HELD.position, HELD.rotation)
  world.setItemCollisions(item, false)
  world.rapier.step()
  const view = { eye: vec3(0, EYES, 0), direction: vec3(0, Math.sin(pitch), -Math.cos(pitch)) }
  return { world, item, view, prop: () => { world.rapier.step(); return propOf(world, item, HELD, view, flat) } }
}
const ends = ({ shape, scale: size }: Item, { position, rotation }: Pose): readonly [low: Vec3, high: Vec3] => {
  if (shape.kind === 'rock') throw new Error('no wood')
  const [a, b] = [shape.limbs[0]![0]!, shape.limbs[0]!.at(-1)!].map((end) => add(position, rotate(rotation, scale(end, size)))) as [Vec3, Vec3]
  return a.y < b.y ? [a, b] : [b, a]
}
const steepness = (item: Item, pose: Pose): number => { const [low, high] = ends(item, pose); return normalize(sub(high, low)).y }
const poseIn = (found: ReturnType<typeof propOf>): Pose => { if (typeof found === 'string') throw new Error(found); return found }

describe('standing a stick up', () => {
  it('it stands upright in the soil where the player looks', () => {
    for (let variant = 0; variant < ITEM_SHAPES.stick.length; variant++) {
      const { item, prop } = scene('stick', variant)
      const pose = poseIn(prop())
      const [low, high] = ends(item, pose)
      expect(steepness(item, pose)).toBeGreaterThan(0.98)
      expect(low.y).toBeLessThan(-0.05)
      expect(high.y).toBeGreaterThan(0.25)
      // Where the middle of the picture is on the ground.
      expect(-low.z).toBeCloseTo(EYES / Math.tan(0.9), 1)
    }
  })

  it('it leans on a trunk behind that spot, without a gap and without going into it', () => {
    const { world, item, prop } = scene('stick', ITEM_SHAPES.stick.length - 2)
    const trunk = 0.2
    world.addCapsule(vec3(0, -1, -1.85), vec3(0, 5, -1.85), trunk, { type: 'tree', id: 5 })
    const pose = poseIn(prop())
    expect(steepness(item, pose)).toBeLessThan(0.97)
    const touches = touchedByThing(world, item, flat, () => null, pose)
    expect(touches.some(({ at }) => at.y > 0.4)).toBe(true)
    expect(restsOn(pose.position, touches.map(({ at }) => at))).toBe(true)
  })
})

describe('standing a branch up', () => {
  it('it needs something to lean on', () => {
    for (let variant = 0; variant < ITEM_SHAPES.branch.length; variant++) expect(scene('branch', variant).prop()).toBe('noHold')
  })

  it('it leans on a trunk that the player looks at, and lies on it in at least two points', () => {
    for (let variant = 0; variant < ITEM_SHAPES.branch.length; variant++) {
      const { world, item, prop } = scene('branch', variant, -0.35)
      world.addCapsule(vec3(0, -1, -2.1), vec3(0, 5, -2.1), 0.25, { type: 'tree', id: 5 })
      const pose = poseIn(prop())
      const steep = steepness(item, pose)
      expect(steep, `${variant}`).toBeGreaterThan(0.6)
      expect(steep, `${variant}`).toBeLessThan(0.999)
      expect(restsOn(pose.position, touchedByThing(world, item, flat, () => null, pose).map(({ at }) => at)), `${variant}`).toBe(true)
    }
  })

  it('it leans on another branch that lies across, and is the next rib of a roof', () => {
    const { world, item, prop } = scene('branch', 0, -0.9)
    const beam = world.addItem({ id: 2, kind: 'branch', variant: 1, scale: 1 }, vec3(0, 1.3, -2.2), { x: 0, y: 0, z: 0, w: 1 })
    world.setFast(beam, true)
    const pose = poseIn(prop())
    expect(touchedByThing(world, item, flat, () => null, pose).some(({ by }) => by === 'thing 2')).toBe(true)
    expect(steepness(item, pose)).toBeLessThan(0.95)
  })
})

it('nothing is stood up inside of something thick', () => {
  const { world, prop } = scene('stick', 0)
  world.addCapsule(vec3(0, -1, -1.05), vec3(0, 4, -1.05), 0.95, { type: 'tree', id: 5 })
  expect(prop()).toBe('noRoom')
})
