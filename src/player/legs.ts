import RAPIER from '@dimforge/rapier3d-compat'
import { clamp, scale, vec3 } from '../core/math'
import { FILTER, type Item, type PhysicsWorld } from '../physics/physicsWorld'
import type { Player } from './player'

/** Shins and feet: a bit wider than the body, so things are shoved before the player stands on them. */
const SHIN = { half: 0.1, radius: 0.33, height: 0.42 } as const
/** What a leg can push with, newtons. */
const FORCE = 190
/** Things hop a little instead of digging into the ground. */
const LIFT = 0.12
const SLOWEST = 0.25
const LEVEL = { x: 0, y: 0, z: 0, w: 1 }

/** Whatever lies in the way is pushed along by walking against it. */
export class Legs {
  private readonly shape = new RAPIER.Capsule(SHIN.half, SHIN.radius)

  constructor(private readonly world: PhysicsWorld) {}

  /** Returns how much the pushing slows the player down: 1 is not at all. `skip` is the thing in the hands. */
  step(player: Player, skip: number | null, dt: number): number {
    const { push, feet } = player
    const speed = Math.hypot(push.x, push.z)
    if (speed < SLOWEST) return 1
    const middle = vec3(feet.x, feet.y + SHIN.height, feet.z)
    const touched = new Map<number, RAPIER.Collider>()
    this.world.rapier.intersectionsWithShape(middle, LEVEL, this.shape, (collider) => {
      const owner = this.world.ownerOf(collider.handle)
      if (owner.type === 'item' && owner.id !== skip && !touched.has(owner.id)) touched.set(owner.id, collider)
      return true
    }, undefined, FILTER.items)
    let mass = 0
    for (const [id, collider] of touched) {
      const item = this.world.items.get(id)
      if (item?.body.isDynamic() && this.shove(item, collider, middle, push, speed, dt)) mass += item.mass
    }
    return clamp(1 / (1 + mass * 0.045), 0.35, 1)
  }

  private shove({ body, mass }: Item, collider: RAPIER.Collider, middle: { x: number; y: number; z: number }, push: { x: number; z: number }, speed: number, dt: number): boolean {
    const at = collider.projectPoint(middle, true)?.point
    if (!at) return false
    const [dx, dz] = [push.x / speed, push.z / speed]
    // Behind the player nothing is pushed.
    if ((at.x - middle.x) * dx + (at.z - middle.z) * dz < -0.05) return false
    const v = body.velocityAtPoint(at)
    const missing = speed * 1.1 - (v.x * dx + v.z * dz)
    if (missing <= 0) return true
    const impulse = Math.min(missing * mass * 0.5, FORCE * dt)
    body.applyImpulseAtPoint(scale(vec3(dx, LIFT, dz), impulse), at, true)
    return true
  }
}
