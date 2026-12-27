import { add, cross, length, lerp, normalize, rotate, scale, vec3, type Vec3 } from '../core/math'
import type { RockShape } from '../world/itemShapes'
import { boneEnd, fingerJoints, HALF_CLOSED, type FingerBends, type Triple } from './handPose'
import { FINGERS, HAND, signOf, type BonePose, type Side } from './skeleton'

/** Distance from a point to the surface of a thing, metres. Negative inside. */
export type Surface = (point: Vec3) => number

/** A stone in its own space, exactly as it is drawn. */
export const rockSurface = ({ surface, radii }: RockShape, size: number): Surface => (point) => {
  const far = length(point)
  return far < 1e-6 ? -radii.y * size : far - surface(scale(point, 1 / far)) * size
}
/** Wood that points along a unit `axis` through the origin. */
export const roundSurface = (axis: Vec3, radius: number): Surface => (point) => length(cross(point, axis)) - radius

/** Direction out of a surface. */
export const outOf = (surface: Surface, { x, y, z }: Vec3): Vec3 => {
  const e = 0.004
  return normalize(vec3(
    surface(vec3(x + e, y, z)) - surface(vec3(x - e, y, z)), surface(vec3(x, y + e, z)) - surface(vec3(x, y - e, z)), surface(vec3(x, y, z + e)) - surface(vec3(x, y, z - e)),
  ))
}

/** Inner side of a gloved palm, seen from the right wrist: the heel, the middle, and the pads below the fingers. Metres. */
const PALM: readonly Vec3[] = [
  vec3(-0.016, -0.028, 0.016), vec3(-0.017, -0.045, -0.018), vec3(-0.017, -0.058, 0.022), vec3(-0.0165, -0.066, 0), vec3(-0.0145, -0.084, -0.028), vec3(-0.0145, -0.086, 0.022),
]
const PALM_LEFT = PALM.map(({ x, y, z }) => vec3(-x, y, z))
export const palmPoints = (side: Side, hand: BonePose): readonly Vec3[] => (side === 'right' ? PALM : PALM_LEFT).map((point) => add(hand.position, rotate(hand.rotation, point)))
/** Direction in which the palm looks. */
export const facingOf = (side: Side, hand: BonePose): Vec3 => rotate(hand.rotation, vec3(-signOf(side), 0, 0))

/** Rounds that lay a hand onto a surface, how little is left at the end, and how much may be left after all of them, metres. */
const LAYING = { rounds: 6, enough: 0.0004, settled: 0.003 } as const
/** A palm that did not get there comes from so far outside, in such steps, metres. */
const COMING = { from: 0.12, step: 0.005, halvings: 4 } as const

/**
 * Comes from outside, one small step after the other, until the palm touches the thing. On flat things the distance to the
 * surface is only right in the middle of them: whoever trusts it elsewhere goes too far, and ends up on the other side.
 */
const comingOnto = (roomAt: (way: number) => number): number => {
  let near = -COMING.from
  while (near < COMING.from && roomAt(near + COMING.step) > 0) near += COMING.step
  let far = near + COMING.step
  for (let i = 0; i < COMING.halvings; i++) {
    const middle = (near + far) / 2
    if (roomAt(middle) > 0) near = middle
    else far = middle
  }
  return near
}

/** Moves a hand along the direction of its palm until it lies on the thing, and not in it. */
export const laidOn = (side: Side, hand: BonePose, surface: Surface): BonePose => {
  const facing = facingOf(side, hand)
  const moved = (way: number): BonePose => ({ ...hand, position: add(hand.position, scale(facing, way)) })
  const roomAt = (way: number): number => Math.min(...palmPoints(side, moved(way)).map(surface))
  let way = 0
  for (let i = 0; i < LAYING.rounds; i++) {
    const gap = roomAt(way)
    if (Math.abs(gap) < LAYING.enough) return moved(way)
    way += gap
  }
  return moved(Math.abs(roomAt(way)) < LAYING.settled ? way : comingOnto(roomAt))
}

/** A finger that finds nothing to lie on bends no further than this. Radians; the thumb goes from 0 to 1. */
const FURTHEST: Triple = [1.45, 1.75, 1.15]
const CLOSED_THUMB: Triple = [1, 1, 1]
/** How open the hand is before it closes: the fingers are bent back a little. */
const OPEN = { finger: -0.32, thumb: 0 } as const
/** The last joint has no muscle of its own: it follows the middle one, and gives way a little on a surface. */
const LAST = { follows: 0.67, gives: 0.2 } as const
/** Gloves are soft: they are pressed in this far, metres. */
const SOFT = 0.0012
const STEPS = 14
const HALVINGS = 5

/** Whether any bone from `joint` on is inside the thing. */
const touches = (side: Side, n: number, hand: BonePose, bends: Triple, joint: number, surface: Surface): boolean => {
  const { radius, lengths } = HAND[n]!
  const joints = fingerJoints(side, n, bends)
  for (let i = joint; i < joints.length; i++) {
    const [from, to] = [joints[i]!.position, boneEnd(side, n, i, joints[i]!)]
    for (const t of lengths[i]! > 0.03 ? [0.5, 1] : [1]) {
      const point = vec3(lerp(from.x, to.x, t), lerp(from.y, to.y, t), lerp(from.z, to.z, t))
      if (surface(add(hand.position, rotate(hand.rotation, point))) < radius - SOFT) return true
    }
  }
  return false
}

const withBend = (bends: Triple, joint: number, angle: number): Triple => [joint === 0 ? angle : bends[0], joint === 1 ? angle : bends[1], joint === 2 ? angle : bends[2]]

interface Closed { readonly bends: Triple; readonly touched: boolean }
/** One joint after the other bends until the finger lies on the surface, as real fingers do when they close around something. */
const closeFinger = (side: Side, n: number, hand: BonePose, surface: Surface): Closed => {
  const open = n === 0 ? OPEN.thumb : OPEN.finger
  let bends: Triple = [open, Math.max(0, open), Math.max(0, open)]
  let touched = false
  for (let joint = 0; joint < 3; joint++) {
    const most = n === 0 ? CLOSED_THUMB[joint]! : joint === 2 ? Math.min(FURTHEST[2], bends[1] * LAST.follows + LAST.gives) : FURTHEST[joint]!
    let free = bends[joint]!
    let held: number | null = null
    for (let i = 1; i <= STEPS && held === null; i++) {
      const angle = lerp(bends[joint]!, most, i / STEPS)
      if (touches(side, n, hand, withBend(bends, joint, angle), joint, surface)) held = angle
      else free = angle
    }
    for (let i = 0; i < HALVINGS && held !== null; i++) {
      const middle = (free + held) / 2
      if (touches(side, n, hand, withBend(bends, joint, middle), joint, surface)) held = middle
      else free = middle
    }
    touched ||= held !== null
    bends = withBend(bends, joint, free)
  }
  return { bends, touched }
}

/** Fingers closed around a thing. One that misses it does as its neighbour. */
export const closedOn = (side: Side, hand: BonePose, surface: Surface): FingerBends => {
  const all = Array.from({ length: FINGERS }, (_, n) => closeFinger(side, n, hand, surface))
  const one = (n: number): Triple => {
    if (all[n]!.touched) return all[n]!.bends
    const neighbour = n === 0 ? undefined : [n - 1, n + 1, n - 2, n + 2].find((at) => at > 0 && all[at]?.touched)
    return neighbour === undefined ? HALF_CLOSED[n]! : all[neighbour]!.bends
  }
  return [one(0), one(1), one(2), one(3), one(4)]
}

/** How deep the thumb would be in the thing although it is spread as far as it goes, metres. */
export const thumbInside = (side: Side, hand: BonePose, surface: Surface): number => {
  const spread = fingerJoints(side, 0, [OPEN.thumb, OPEN.thumb, OPEN.thumb])
  return Math.max(0, ...spread.map((pose, joint) => HAND[0]!.radius - surface(add(hand.position, rotate(hand.rotation, boneEnd(side, 0, joint, pose))))))
}

/** How evenly the palm lies on the surface: the widest gap, metres. */
export const gapBelow = (side: Side, hand: BonePose, surface: Surface): number => Math.max(...palmPoints(side, hand).map(surface))
