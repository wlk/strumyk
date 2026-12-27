import { clamp, clamp01, lerp3, length, normalize, sub, turnBetween, vec3, type Vec3 } from '../core/math'
import { FILTER, type PhysicsWorld, type Trunk } from '../physics/physicsWorld'
import type { View } from './hands'
import { canReach, yawOf } from './stoop'

/** From where a trunk can be pushed, metres. */
export const TREE_REACH = 1.45
/**
 * Hazels are as thin as a wrist, and nobody should have to aim at one: a trunk counts this far beside the middle of the picture,
 * and from its foot up into its crown. Whoever looks down at their boots means what lies there. Radians.
 */
const AIM = { aside: (25 * Math.PI) / 180, upright: (55 * Math.PI) / 180 } as const
/** Hands take hold of it between the belly and the forehead, wherever the player looks: metres from the eyes. */
const HANDS = { below: 0.6, above: 0.1 } as const

export interface TrunkAhead { readonly id: number; readonly point: Vec3 }
/** `gap`: radians between the middle of the picture and the bark, 0 for a trunk that covers it. */
interface Candidate { readonly id: number; readonly middle: Vec3; readonly gap: number; readonly far: number }

const flat = (from: Vec3, to: Vec3): number => Math.hypot(to.x - from.x, to.z - from.z)

/** Where hands would take hold of a trunk, or null if none of it is as high as they are. */
const holdOn = ({ segment: { a, b } }: Trunk, eye: Vec3, { eye: upright, direction }: View): Vec3 | null => {
  const [lowest, highest] = [upright.y - HANDS.below, upright.y + HANDS.above]
  if (Math.max(a.y, b.y) < lowest || Math.min(a.y, b.y) > highest) return null
  const rise = direction.y / Math.max(1e-6, Math.hypot(direction.x, direction.z))
  const height = clamp(eye.y + rise * flat(eye, a), lowest, highest)
  const tall = b.y - a.y
  return lerp3(a, b, Math.abs(tall) < 1e-6 ? 0.5 : clamp01((height - a.y) / tall))
}

const candidate = (trunk: Trunk, eye: Vec3, view: View): Candidate | null => {
  const middle = holdOn(trunk, eye, view)
  if (!middle) return null
  const { radius } = trunk.segment
  const far = flat(eye, middle)
  if (far - radius > TREE_REACH) return null
  const aside = Math.abs(turnBetween(yawOf(view), yawOf({ eye, direction: sub(middle, eye) })))
  const gap = Math.max(0, aside - Math.asin(Math.min(1, radius / Math.max(1e-6, far))))
  return gap > AIM.aside ? null : { id: trunk.id, middle, gap, far }
}

/** The bark that the hands get to, if nothing solid is in the way. */
const barkOf = (world: PhysicsWorld, eye: Vec3, { id, middle }: Candidate): Vec3 | null => {
  const way = sub(middle, eye)
  const hit = world.castRay(eye, normalize(way), length(way), FILTER.solid)
  return hit?.owner.type === 'tree' && hit.owner.id === id ? hit.point : null
}

/**
 * The trunk that somebody means who stands in front of it and looks about in its direction. `eye`: of the body as it is bent now.
 * `seen`: the tree in the middle of the picture, if there is one. Then it can only be that one, however steep the look is.
 */
export const trunkAhead = (world: PhysicsWorld, eye: Vec3, view: View, seen: number | null): TrunkAhead | null => {
  if (seen === null && Math.abs(view.direction.y) > Math.sin(AIM.upright)) return null
  const candidates = world.trunksAround(view.eye, vec3(TREE_REACH, HANDS.below, TREE_REACH))
    .flatMap((trunk) => (seen === null || trunk.id === seen ? candidate(trunk, eye, view) ?? [] : []))
    .sort((a, b) => a.gap - b.gap || a.far - b.far)
  for (const found of candidates) {
    const point = barkOf(world, eye, found)
    if (point && canReach(view, point)) return { id: found.id, point }
  }
  return null
}
