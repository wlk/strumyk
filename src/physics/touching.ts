import RAPIER from '@dimforge/rapier3d-compat'
import { add, length, lerp3, quatFromUp, rotate, scale, sub, vec3, type Quat, type Vec3 } from '../core/math'
import { lumpKey, sizeOf, turnOf, type Lump } from '../world/daub'
import { FILTER, mudDesc, type Item, type PhysicsWorld } from './physicsWorld'
import type { Contact } from './support'

/** Things this close to each other touch, metres. Mud reaches a little further, because it clings to what it lies on. */
const CLOSE = { thing: 0.025, mud: 0.035 } as const
/** More lumps than this around a place say nothing new. And nobody may pile up so many that looking at them stops the game. */
const MOST = { mud: 16, all: 160 } as const
/** Something faster than this is on its way, and nothing leans on it, m/s. */
const STILL = 0.1

export type GroundHeight = (x: number, z: number) => number
export const thingName = (id: number): string => `thing ${id}`
export const mudName = (key: string): string => `mud ${key}`

/** What touches something: with a loose thing that only lies there, its number, because it may move away later. */
export interface Touch extends Contact { readonly loose: number | null; readonly isGround?: true }

/** The name of a lump, by the handle of its collider. */
export type LumpAt = (handle: number) => string | null

interface Probe { readonly shape: RAPIER.Shape; readonly at: Vec3; readonly turn: Quat }

const UPRIGHT: Quat = { x: 0, y: 0, z: 0, w: 1 }
/** A piece of wood from one round end to the other. */
export const woodProbe = (a: Vec3, b: Vec3, radius: number): Probe => {
  const axis = sub(b, a)
  const far = length(axis)
  return { shape: new RAPIER.Capsule(far / 2, radius), at: lerp3(a, b, 0.5), turn: far > 1e-6 ? quatFromUp(scale(axis, 1 / far)) : UPRIGHT }
}
/** Where a thing is, or where it could be. */
export interface Pose { readonly position: Vec3; readonly rotation: Quat }
const poseOf = ({ body }: Item): Pose => ({ position: body.translation(), rotation: body.rotation() })

const probesOf = ({ shape, scale: size }: Item, { position: at, rotation: turn }: Pose): readonly Probe[] => {
  if (shape.kind === 'rock') return [{ shape: new RAPIER.Ball(Math.max(shape.radii.x, shape.radii.z) * size), at, turn }]
  const place = (p: Vec3): Vec3 => add(at, rotate(turn, scale(p, size)))
  return shape.capsules.map(({ a, b, radius }) => woodProbe(place(a), place(b), radius * size))
}

/** Everything that a probe touches, but not the ground: that has no inside for the engine. `skip`: the thing itself. */
const touchesOf = (world: PhysicsWorld, probes: readonly Probe[], close: number, skip: number | null, lumpAt: LumpAt): readonly Touch[] => {
  const found: Touch[] = []
  let [mud, seen] = [0, 0]
  for (const { shape, at, turn } of probes) {
    const around = shape instanceof RAPIER.Capsule ? new RAPIER.Capsule(shape.halfHeight, shape.radius + close) : shape instanceof RAPIER.Ball ? new RAPIER.Ball(shape.radius + close) : shape
    world.rapier.intersectionsWithShape(at, turn, around, (collider) => {
      if (++seen > MOST.all) return false
      const owner = world.ownerOf(collider.handle)
      if (owner.type === 'ground' || (owner.type === 'item' && (owner.id === skip || world.isTaken(owner.id)))) return true
      if (owner.type === 'mud' && ++mud > MOST.mud) return true
      const point = collider.contactShape(shape, at, turn, close * 2)?.point1 ?? at
      if (owner.type === 'mud') found.push({ by: mudName(lumpAt(collider.handle) ?? ''), at: point, loose: null })
      else if (owner.type !== 'item') found.push({ by: null, at: point, loose: null })
      else {
        const other = world.items.get(owner.id)
        if (other && world.isFast(other)) found.push({ by: thingName(owner.id), at: point, loose: null })
        else if (other?.body.isDynamic() && length(other.body.linvel()) < STILL) found.push({ by: null, at: point, loose: owner.id })
      }
      return true
    }, undefined, FILTER.world)
  }
  return found
}

/** Where a piece of wood meets the ground: looked at every few centimetres. */
const ALONG = 0.12
const onGround = (probes: readonly Probe[], ground: GroundHeight): readonly Touch[] => probes.flatMap(({ shape, at, turn }) => {
  const [half, radius] = shape instanceof RAPIER.Capsule ? [shape.halfHeight, shape.radius] : [0, shape instanceof RAPIER.Ball ? shape.radius : 0]
  const count = Math.max(1, Math.ceil((2 * half) / ALONG))
  return Array.from({ length: count + 1 }, (_, n) => add(at, rotate(turn, vec3(0, half * ((2 * n) / count - 1), 0))))
    .filter(({ x, y, z }) => y - radius - ground(x, z) < CLOSE.thing).map((point) => ({ by: null, at: point, loose: null, isGround: true }))
})

/** All that a thing leans on, lies on or is held by, where it is or in another place. */
export const touchedByThing = (world: PhysicsWorld, item: Item, ground: GroundHeight, lumpAt: LumpAt, pose = poseOf(item)): readonly Touch[] => {
  const probes = probesOf(item, pose)
  return [...touchesOf(world, probes, CLOSE.thing, item.id, lumpAt), ...onGround(probes, ground)]
}

/** All that a lump of mud clings to. */
export const touchedByMud = (world: PhysicsWorld, lump: Lump, ground: GroundHeight, lumpAt: LumpAt): readonly Touch[] => {
  const { wide, thick } = sizeOf(lump)
  const { at } = lump
  const probe: Probe = { shape: mudDesc(wide + CLOSE.mud, thick + CLOSE.mud).shape, at, turn: turnOf(lump) }
  const touches = touchesOf(world, [probe], CLOSE.mud, null, lumpAt).filter(({ by }) => by !== mudName(lumpKey(lump)))
  // The lowest point of a tilted lump is somewhere between its rim and its back.
  const low = Math.hypot(wide * Math.hypot(lump.out.x, lump.out.z), thick * lump.out.y)
  return at.y - low - ground(at.x, at.z) < CLOSE.mud ? [...touches, { by: null, at, loose: null, isGround: true }] : touches
}
