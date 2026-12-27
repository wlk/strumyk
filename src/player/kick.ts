import RAPIER from '@dimforge/rapier3d-compat'
import { add, length, scale, sub, vec3, type Vec3 } from '../core/math'
import { FILTER, type Owner, type PhysicsWorld } from '../physics/physicsWorld'

export const KICK = {
  /** The whole movement, and when the boot lands. */
  seconds: 0.5, lands: 0.2,
  /** How far from the middle of the body the boot can land, metres. */
  nearest: 0.35, reach: 0.95,
  /** Height of the swinging boot, and how far below the feet it still reaches. */
  height: 0.2, below: 0.6,
  /** What it does to ice, and its weight as a tool: a boot with a leg behind it. */
  radius: 0.45, force: 1, mass: 1.6,
} as const

const SEARCH_STEP = 0.1
/** Loose things are caught by a boot of this size that passes just above the ground. */
const TOE = { radius: 0.27, ahead: 0.66, height: 0.16 } as const
/** Higher than any loose thing, metres above the feet. */
const ABOVE = 2
const LEVEL = { x: 0, y: 0, z: 0, w: 1 }

export type KickTarget =
  | { readonly type: 'ice'; readonly position: Vec3 }
  | { readonly type: 'thing'; readonly owner: Owner; readonly position: Vec3 }

/** The movement of the leg: forward until the boot lands, then back. */
export class Kick {
  private time: number | null = null

  /** How far the leg is stretched, 0..1. */
  get stretch(): number {
    if (this.time === null) return 0
    const t = this.time < KICK.lands ? this.time / KICK.lands : 1 - (this.time - KICK.lands) / (KICK.seconds - KICK.lands)
    return Math.sin((t * Math.PI) / 2)
  }

  /** Whether the boot is still on its way to where it lands. */
  get swingsOut(): boolean { return this.time !== null && this.time < KICK.lands }

  /** Returns false while the last kick is not over. */
  start(): boolean {
    if (this.time !== null) return false
    this.time = 0
    return true
  }

  /** Returns true in the moment in which the boot lands. */
  step(dt: number): boolean {
    if (this.time === null) return false
    const before = this.time
    const now = before + dt
    this.time = now < KICK.seconds ? now : null
    return before < KICK.lands && now >= KICK.lands
  }
}

/** Distances from the body where the boot could land, the one the player looks at first. */
const distances = (eyeHeight: number, direction: Vec3): readonly number[] => {
  const flat = Math.hypot(direction.x, direction.z)
  const looked = direction.y < 0 ? (eyeHeight * flat) / -direction.y : Infinity
  const wanted = Math.min(KICK.reach, Math.max(KICK.nearest, looked))
  const all = Array.from({ length: Math.floor((KICK.reach - KICK.nearest) / SEARCH_STEP) + 1 }, (_, n) => KICK.nearest + n * SEARCH_STEP)
  return [wanted, ...all.toSorted((a, b) => Math.abs(a - wanted) - Math.abs(b - wanted))]
}

/** The height of solid ice at a spot, or null. */
export type IceAt = (x: number, z: number) => number | null
const isUnderIce = ({ x, y, z }: Vec3, iceAt: IceAt): boolean => (iceAt(x, z) ?? -Infinity) > y

/** The loose thing that the boot meets first. Ice keeps the boot off everything that lies below it. */
const itemAhead = (world: PhysicsWorld, feet: Vec3, ahead: Vec3, iceAt: IceAt): KickTarget | null => {
  const heel = vec3(feet.x, feet.y + TOE.height, feet.z)
  let best: { readonly owner: Owner; readonly position: Vec3 } | null = null
  world.rapier.intersectionsWithShape(add(heel, scale(ahead, TOE.ahead)), LEVEL, new RAPIER.Ball(TOE.radius), (collider) => {
    const position = collider.projectPoint(heel, true)?.point
    const top = position && collider.projectPoint(vec3(position.x, feet.y + ABOVE, position.z), true)?.point
    if (position && top && !isUnderIce(top, iceAt) && (!best || length(sub(position, heel)) < length(sub(best.position, heel)))) best = { owner: world.ownerOf(collider.handle), position }
    return true
  }, undefined, FILTER.items)
  return best && { type: 'thing', ...(best as { readonly owner: Owner; readonly position: Vec3 }) }
}

export interface Stand { readonly feet: Vec3; readonly eye: Vec3; readonly direction: Vec3 }

/** What the boot would hit: something in its way, or else the ice ahead. Nobody has to aim exactly. */
export const findKickTarget = (world: PhysicsWorld, { feet, eye, direction }: Stand, iceAt: IceAt): KickTarget | null => {
  const flat = Math.max(1e-6, Math.hypot(direction.x, direction.z))
  const ahead = vec3(direction.x / flat, 0, direction.z / flat)
  const item = itemAhead(world, feet, ahead, iceAt)
  if (item) return item
  const met = world.castRay(vec3(feet.x, feet.y + KICK.height, feet.z), ahead, KICK.reach)
  const hit = met && !isUnderIce(met.point, iceAt) ? met : null
  if (hit && hit.owner.type !== 'ground') return { type: 'thing', owner: hit.owner, position: hit.point }
  const room = hit?.distance ?? Infinity
  for (const distance of distances(eye.y - feet.y, direction)) {
    if (distance > room) continue
    const [x, z] = [feet.x + ahead.x * distance, feet.z + ahead.z * distance]
    const y = iceAt(x, z)
    if (y !== null && Math.abs(y - feet.y) < KICK.below) return { type: 'ice', position: vec3(x, y, z) }
  }
  return hit && { type: 'thing', owner: hit.owner, position: hit.point }
}
