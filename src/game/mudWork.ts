import RAPIER from '@dimforge/rapier3d-compat'
import { add, distance, length, lerp3, normalize, scale, sub, vec3, type Vec3 } from '../core/math'
import { FILTER, type Item, type PhysicsWorld } from '../physics/physicsWorld'
import type { Daub } from '../world/daub'
import type { Ground } from '../world/ground'

/** Soil thrown at a frame of sticks catches on what is this close to its way, metres: gaps up to twice as wide are filled. */
const CATCHES = 0.07
/** What lies lower than this is covered with soil like the ground around it, metres. */
const LOW = 0.1
/** Mud faces half way between the surface and the player: round sticks have no surface to speak of. */
const TOWARD_PLAYER = 0.5
/** Soil does not stick to what moves faster than this, m/s. */
const STILL = 0.1
const LEVEL = { x: 0, y: 0, z: 0, w: 1 }

/** Where soil meets wood, stone or mud. `lump`: the name of the lump that is there already. */
export interface MudSpot { readonly point: Vec3; readonly out: Vec3; readonly lump: string | null }

/** What the shovel and the hands do to things that somebody built. */
export interface Works {
  /** Where soil from the shovel would stick, if it meets anything but the ground first. */
  sticksAt(eye: Vec3, direction: Vec3, reach: number): MudSpot | null
  /** Returns whether there was room for it. */
  put(spot: MudSpot, volume: number): boolean
  /** Returns how much came off. */
  take(spot: MudSpot, volume: number): number
  /** The hands pull at something that stands fast. */
  loosen(item: Item): void
}

export const NO_WORKS: Works = { sticksAt: () => null, put: () => false, take: () => 0, loosen: () => {} }

/** Mud on wood and stones, as the shovel meets it. */
export class MudWork implements Works {
  private readonly ball = new RAPIER.Ball(CATCHES)

  constructor(
    private readonly world: PhysicsWorld, private readonly ground: Ground, private readonly daub: Daub,
    private readonly lumpAt: (handle: number) => string | null, readonly loosen: (item: Item) => void,
  ) {}

  sticksAt(eye: Vec3, direction: Vec3, reach: number): MudSpot | null {
    const { world, ground } = this
    const straight = world.castRay(eye, direction, reach)
    const lump = straight?.owner.type === 'mud' ? this.lumpAt(straight.handle) : null
    if (straight && lump) return { point: straight.point, out: straight.normal, lump }
    // Not further than the ground in the middle of the picture.
    const floor = world.castRay(eye, direction, reach, FILTER.solid)
    const most = floor?.owner.type === 'ground' ? floor.distance : reach
    const hit = world.rapier.castShape(eye, LEVEL, direction, this.ball, 0, most, true, undefined, FILTER.world, undefined, undefined, (collider) => this.isSolid(collider))
    if (!hit) return null
    const { x, y, z } = hit.witness1
    const point = vec3(x, y, z)
    if (distance(point, eye) > reach || !ground.canChange(x, z) || y - ground.heightAt(x, z) < LOW) return null
    const away = normalize(sub(add(eye, scale(direction, hit.time_of_impact)), point))
    return { point, out: normalize(lerp3(away, scale(direction, -1), TOWARD_PLAYER)), lump: hit.collider ? this.lumpAt(hit.collider.handle) : null }
  }

  private isSolid({ handle }: RAPIER.Collider): boolean {
    const owner = this.world.ownerOf(handle)
    if (owner.type === 'ground' || owner.type === 'planks') return false
    if (owner.type !== 'item') return true
    const item = this.world.items.get(owner.id)
    return item !== undefined && item.kind !== 'shovel' && !this.world.isTaken(item.id) && !item.body.isKinematic() && length(item.body.linvel()) < STILL
  }

  put({ point, out }: MudSpot, volume: number): boolean { return this.daub.put(point, out, volume) }

  take({ lump }: MudSpot, volume: number): number { return lump === null ? 0 : this.daub.take(lump, volume) }
}
