import RAPIER from '@dimforge/rapier3d-compat'
import { clamp, scale, vec3 } from '../core/math'
import { FILTER, type Item, type PhysicsWorld } from '../physics/physicsWorld'
import type { ItemKind } from '../world/layout'
import type { Player } from './player'

/** Shins and feet: a bit wider than the body, so things are shoved before the player stands on them. */
const SHIN = { half: 0.1, radius: 0.33, height: 0.42 } as const
/** What a leg can push with, newtons. */
const FORCE = 190
const SLOWEST = 0.25

/** How a thing gives way to a leg that walks into it. */
interface Yielding {
  /** The ground keeps it with this much force for each of its kilograms, newtons. */
  readonly held: number
  /** It gets no faster than this share of the speed of the walker. */
  readonly ahead: number
  /** It hops by this share of the push instead of digging into the ground. */
  readonly lift: number
  /** It is met where it is nearest to the shin, and turns over. Otherwise the boot meets it low down, and it slides. */
  readonly rolls: boolean
}
/** Wood and all that is light lies on top of the leaves, and stays ahead of whoever walks on. */
const LOOSE: Yielding = { held: 0, ahead: 1.1, lift: 0.12, rolls: true }
/**
 * A stone lies in a bed of its own in the soil. What is left of the push after the ground has kept its share scuffs a small one aside,
 * slower than the walker, who leaves it behind. Before, stones of any weight rolled ahead of the boots like balls.
 */
const BEDDED: Yielding = { held: 24, ahead: 0.3, lift: 0, rolls: false }
const YIELDING: Record<ItemKind, Yielding> = { rock: BEDDED, stick: LOOSE, branch: LOOSE, log: LOOSE, shovel: LOOSE, bark: LOOSE, fungus: LOOSE, moss: LOOSE }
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

  /** Returns whether the thing gives way: what the ground keeps is not pushed, and is stepped onto or walked around. */
  private shove({ body, mass, kind }: Item, collider: RAPIER.Collider, middle: { x: number; y: number; z: number }, push: { x: number; z: number }, speed: number, dt: number): boolean {
    const at = collider.projectPoint(middle, true)?.point
    if (!at) return false
    const [dx, dz] = [push.x / speed, push.z / speed]
    // Behind the player nothing is pushed.
    if ((at.x - middle.x) * dx + (at.z - middle.z) * dz < -0.05) return false
    const { held, ahead, lift, rolls } = YIELDING[kind]
    const force = FORCE - held * mass
    if (force <= 0) return false
    const v = rolls ? body.velocityAtPoint(at) : body.linvel()
    const missing = speed * ahead - (v.x * dx + v.z * dz)
    if (missing <= 0) return true
    const impulse = scale(vec3(dx, lift, dz), Math.min(missing * mass * 0.5, force * dt))
    if (rolls) body.applyImpulseAtPoint(impulse, at, true)
    else body.applyImpulse(impulse, true)
    return true
  }
}
