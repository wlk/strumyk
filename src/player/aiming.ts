import { dot, length, normalize, sub, type Vec3 } from '../core/math'
import { FILTER, type Item, type PhysicsWorld } from '../physics/physicsWorld'
import type { AimTarget, View } from './hands'
import { canReach, hasRoomFor } from './stoop'
import { TREE_REACH, trunkAhead } from './trunkAhead'

/** How far the player sees what could be taken, metres. */
const SIGHT = 2.7
/** Small sticks are hard to hit exactly: accept items this close to the crosshair. */
const AIM_CONE = Math.cos((11 * Math.PI) / 180)
/** Nothing further away than this along x or z is looked at, metres. */
const AROUND = 5

export interface Aim {
  /** From here the player looks, bent down or not. */
  readonly eye: Vec3
  /** The view of the same player standing upright: hands reach as far as the body bends from there. */
  readonly view: View
  /** Things that the hands are busy with. */
  readonly busy: ReadonlySet<number>
  /** Whether the hands that would come for a thing get to it. */
  readonly isInReach: (item: Item) => boolean
}

/** Neither these hands have it nor those of another player. */
const isFree = (world: PhysicsWorld, { busy }: Aim, id: number): boolean => !busy.has(id) && !world.isTaken(id)

/** Long wood is taken where the player looks at it, everything else where the hands fit around it. */
const isTakeable = (world: PhysicsWorld, { view, isInReach }: Aim, item: Item, point: Vec3): boolean =>
  canReach(view, point) && (item.kind === 'branch' || item.kind === 'log' ? hasRoomFor(world, view, point) : isInReach(item))

interface Candidate { readonly score: number; readonly id: number; readonly point: Vec3 }
/** The part of a thing that is closest to the crosshair, if it is closer than `least`: cosine of the angle between them. */
const seenPart = (world: PhysicsWorld, { eye, view }: Aim, item: Item, least: number): Candidate | null => {
  let best: Candidate | null = null
  for (const float of item.floats) {
    const point = world.toWorld(item, float.local)
    const offset = sub(point, eye)
    const distance = length(offset)
    const score = dot(offset, view.direction) / Math.max(distance, 1e-6)
    if (distance <= SIGHT && score > (best?.score ?? least) && canReach(view, point)) best = { score, id: item.id, point }
  }
  return best
}

const nearestInCone = (world: PhysicsWorld, aim: Aim): AimTarget | null => {
  const { eye } = aim
  let best: Candidate | null = null
  for (const item of world.nearby) {
    if (!item.body.isEnabled() || !isFree(world, aim, item.id)) continue
    const p = item.body.translation()
    if (Math.abs(p.x - eye.x) > AROUND || Math.abs(p.z - eye.z) > AROUND) continue
    const part = seenPart(world, aim, item, best?.score ?? AIM_CONE)
    // What is out of reach does not hide what is not.
    if (part && isTakeable(world, aim, item, part.point)) best = part
  }
  if (!best) return null
  const offset = sub(best.point, eye)
  const wall = world.castRay(eye, normalize(offset), Math.max(0.05, length(offset) - 0.15), FILTER.solid)
  return wall ? null : { type: 'item', id: best.id, point: best.point }
}

/** The thing in the middle of the picture that the hands can get to: an item before a tree. Nobody has to aim exactly at either. */
export const aimAt = (world: PhysicsWorld, aim: Aim): AimTarget | null => {
  const { eye, view } = aim
  const hit = world.castRay(eye, view.direction, SIGHT)
  const seenItem = hit?.owner.type === 'item' && isFree(world, aim, hit.owner.id) ? world.items.get(hit.owner.id) : undefined
  if (hit && seenItem && isTakeable(world, aim, seenItem, hit.point)) return { type: 'item', id: seenItem.id, point: hit.point }
  const near = nearestInCone(world, aim)
  if (near) return near
  const seen = hit?.owner.type === 'tree' && hit.distance < TREE_REACH ? { id: hit.owner.id, point: hit.point } : null
  const trunk = trunkAhead(world, eye, view, seen?.id ?? null) ?? seen
  return trunk && { type: 'tree', ...trunk }
}
