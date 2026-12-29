import { beforeAll, describe, expect, it } from 'vitest'
import { length, rotate, quatFromAxis, quatFromYaw, quatInverse, quatMultiply, sub, turnBetween, vec3, type Vec3 } from '../src/core/math'
import { cameraOn, SpotSearch, wayTo, type Perch, type Subject } from '../src/game/lookout/spot'
import { FILTER, loadRapier, PhysicsWorld } from '../src/physics/physicsWorld'

beforeAll(loadRapier)

/** Somebody who sits in the middle of a level world and looks toward -z. The picture is as wide as that of most screens. */
const LENS = { across: 1.13, up: 0.64 }
const EYE = vec3(0, 1.25, 0)
const HERE: Subject = { eye: EYE, feet: vec3(0, 0, -0.4), yaw: 0, works: [] }

const levelWorld = (build: (world: PhysicsWorld) => void = () => undefined): PhysicsWorld => {
  const world = new PhysicsWorld()
  world.addGround(() => 0, { minX: -40, maxX: 40, minZ: -40, maxZ: 40 }, 1)
  build(world)
  world.step()
  return world
}
const trunk = (world: PhysicsWorld, x: number, z: number, radius = 0.3): void => world.addCapsule(vec3(x, 0, z), vec3(x, 25, z), radius, { type: 'tree', id: 1 })
const find = (world: PhysicsWorld, subject = HERE): Perch | null => {
  const search = new SpotSearch({ physics: world, groundAt: () => 0 }, subject, LENS)
  for (let n = 0; n < 5000 && !search.isDone; n++) search.step()
  expect(search.isDone).toBe(true)
  return search.found
}
const isFree = (world: PhysicsWorld, from: Vec3, to: Vec3): boolean => {
  const way = sub(to, from)
  const far = length(way)
  return world.castRay(from, vec3(way.x / far, way.y / far, way.z / far), far, FILTER.world) === null
}
/** Where a place is in the picture: -1..1 to both sides. */
const inPicture = (spot: Perch, turned: number, place: Vec3): { readonly x: number; readonly y: number } => {
  const turn = quatMultiply(quatFromYaw(spot.yaw + turned), quatFromAxis(vec3(1, 0, 0), -spot.tilt))
  const seen = rotate(quatInverse(turn), sub(place, cameraOn(spot, turned)))
  return { x: seen.x / -seen.z / LENS.across, y: seen.y / -seen.z / LENS.up }
}
/** Every few degrees of the way that the camera drifts. */
const drift = ({ room }: Perch): readonly number[] => Array.from({ length: 21 }, (_, n) => -room.left + ((room.left + room.right) * n) / 20)

describe('a place for the camera above somebody who sits', () => {
  it('is behind them and high up, with them in the middle of the picture', () => {
    const spot = find(levelWorld())!
    const camera = cameraOn(spot)
    expect(Math.abs(turnBetween(spot.yaw, HERE.yaw))).toBeLessThan(0.1)
    expect(camera.y).toBeGreaterThan(7)
    expect(camera.z).toBeGreaterThan(4)
    const { x, y } = inPicture(spot, 0, EYE)
    expect(Math.hypot(x, y)).toBeLessThan(0.25)
  })

  it('lets the camera swing around them where nothing is in the way', () => {
    const { room } = find(levelWorld())!
    expect(Math.min(room.left, room.right)).toBeGreaterThan(0.5)
  })

  it('is where no trunk hides them, now or later', () => {
    const world = levelWorld((to) => { for (const [x, z] of [[0, 3], [-1.6, 3], [1.9, 4], [4, 2], [-5, 5], [-4, -3]] as const) trunk(to, x, z) })
    const spot = find(world)!
    for (const turned of drift(spot)) {
      const camera = cameraOn(spot, turned)
      expect(isFree(world, camera, EYE), `turned by ${turned}`).toBe(true)
      expect(world.trunksAround(camera, vec3(0.4, 0.4, 0.4))).toEqual([])
    }
  })

  it('can be reached from the head without touching wood', () => {
    // A limb over the shoulder of whoever sits, and a trunk behind.
    const world = levelWorld((to) => {
      to.addCapsule(vec3(-3, 4, 1.8), vec3(3, 4, 1.8), 0.15, { type: 'tree', id: 1 })
      trunk(to, 0.3, 4.4)
    })
    const spot = find(world)!
    const way = Array.from({ length: 40 }, (_, n) => wayTo(EYE, cameraOn(spot), 0.02 + (n / 39) * 0.98))
    for (let n = 1; n < way.length; n++) expect(isFree(world, way[n - 1]!, way[n]!), `piece ${n}`).toBe(true)
  })

  it('is not there under a roof', () => {
    const world = levelWorld((to) => { for (let z = -3; z <= 3; z += 0.5) to.addCapsule(vec3(-3, 2.4, z), vec3(3, 2.4, z), 0.3, { type: 'wood' }) })
    expect(find(world)).toBeNull()
  })

  it('shows what was changed around them as well, from further away', () => {
    const [plain, works] = [find(levelWorld())!, [vec3(9, 0, -4), vec3(9.5, 0.3, -5), vec3(-8, 0, -6), vec3(3, 0, -2), vec3(-7, 0, 3)]]
    const spot = find(levelWorld(), { ...HERE, works })!
    expect(spot.distance).toBeGreaterThan(plain.distance)
    for (const place of [EYE, ...works]) {
      const { x, y } = inPicture(spot, 0, place)
      expect(Math.max(Math.abs(x), Math.abs(y)), JSON.stringify(place)).toBeLessThan(0.98)
    }
  })

  it('stays with them if all that was changed is far away on one side', () => {
    const spot = find(levelWorld(), { ...HERE, works: Array.from({ length: 30 }, (_, n) => vec3(20 + (n % 3), 0, n % 5)) })!
    const { x, y } = inPicture(spot, 0, EYE)
    expect(Math.max(Math.abs(x), Math.abs(y))).toBeLessThan(0.98)
  })

  it('is above the slope on which they sit, not in it', () => {
    const slope = (_x: number, z: number): number => z * 0.9
    const world = new PhysicsWorld()
    world.addGround(slope, { minX: -40, maxX: 40, minZ: -40, maxZ: 40 }, 1)
    world.step()
    const search = new SpotSearch({ physics: world, groundAt: slope }, HERE, LENS)
    while (!search.isDone) search.step()
    const camera = cameraOn(search.found!)
    expect(camera.y - slope(camera.x, camera.z)).toBeGreaterThan(3.5)
  })
})
