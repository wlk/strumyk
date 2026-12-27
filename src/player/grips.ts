import { add, clamp, cross, length, lerp3, normalize, quatFromAxes, quatInverse, rotate, scale, sub, vec3, type Quat, type Vec3 } from '../core/math'
import type { Item } from '../physics/physicsWorld'
import { SHOVEL } from '../world/itemShapes'
import { aheadOf, rightOf } from './head'
import { HAND, signOf, SIDES, square, type BonePose, type Side } from './skeleton'

/** Where a hand is and what its fingers do. The place is that of the wrist. */
export interface HandPose extends BonePose {
  /** Bend of the three joints of every finger, radians. */
  readonly curl: readonly [number, number, number]
  /** 0: the thumb lies beside the palm, 1: it closes over the fingers. */
  readonly thumb: number
}
export type Grips = Readonly<Record<Side, HandPose | null>>
export const NO_GRIPS: Grips = Object.freeze({ left: null, right: null })

/** From the wrist to the middle of the palm, and half the thickness of a gloved hand, metres. */
const PALM = { along: 0.07, thick: 0.017 } as const
/** Stones heavier than this take both hands, kilograms. */
export const TWO_HANDED = 6
/** A stick is held this far behind its middle, metres, but not at its very end. */
const STICK = { behind: 0.08, most: 0.36 } as const
/** On the shovel the right hand stays at the end of the handle. The left one slides: as far down as the arm reaches, metres. */
const SHOVEL_HANDS = { right: SHOVEL.grip + 0.06, left: [0.42, 0.34, 0.26, 0.18].map((down) => SHOVEL.grip + down), reach: 0.66 } as const
/** The left shoulder, roughly, seen from the eyes. */
const LEFT_SHOULDER = { side: -0.18, up: -0.26, ahead: -0.12 } as const
const FINGER = 0.01

/** Turn of a hand whose fingers point along `fingers` and whose palm faces `palm`; both at right angles. */
export const handTurn = (side: Side, fingers: Vec3, palm: Vec3): Quat => {
  const x = scale(palm, -signOf(side))
  const y = scale(fingers, -1)
  return quatFromAxes(x, y, cross(x, y))
}

/** Fingers bent around something round: a thin stick is enclosed, a big stone only touched. */
export const curlAround = (radius: number): HandPose['curl'] => {
  const [a, b, c] = HAND[2]!.lengths
  const joint = (bone: number): number => 2 * Math.atan(bone / 2 / (radius + FINGER))
  return [joint(a), joint(b), joint(c)]
}

/** A palm on a surface: `palm` is the direction into the thing, `fingers` roughly where the fingers point. */
export const palmOn = (side: Side, surface: Vec3, palm: Vec3, fingers: Vec3, radius: number, thumb = 0.6): HandPose => {
  const along = square(fingers, palm)
  const position = sub(surface, add(scale(palm, PALM.thick), scale(along, PALM.along)))
  return { position, rotation: handTurn(side, along, palm), curl: curlAround(radius), thumb }
}

/** Around a handle that points along `axis`; the thumb is on the side of `axis`, the palm faces about `palm`. */
const around = (side: Side, middle: Vec3, axis: Vec3, palm: Vec3, radius: number): HandPose => {
  const facing = square(palm, axis)
  const across = scale(cross(facing, axis), signOf(side))
  // The handle lies a little askew in the palm, as it does in a relaxed wrist.
  const fingers = normalize(add(across, scale(axis, 0.45)))
  return palmOn(side, sub(middle, scale(facing, radius)), facing, fingers, radius, 0.95)
}

const local = (item: BonePose, point: Vec3): Vec3 => add(item.position, rotate(item.rotation, point))

const gripRock = (item: Item, at: BonePose, yaw: number): Grips => {
  const { shape } = item
  if (shape.kind !== 'rock') return NO_GRIPS
  const [ahead, right] = [aheadOf(yaw), rightOf(yaw)]
  const touch = (side: Side, out: Vec3, fingers: Vec3): HandPose => {
    const distance = shape.surface(rotate(quatInverse(at.rotation), out)) * item.scale
    return palmOn(side, add(at.position, scale(out, distance)), scale(out, -1), fingers, distance, 0.35)
  }
  const from = (r: number, up: number, a: number): Vec3 => normalize(add(scale(right, r), add(vec3(0, up, 0), scale(ahead, a))))
  if (item.mass <= TWO_HANDED) return { left: null, right: touch('right', from(0.84, -0.42, -0.3), add(ahead, vec3(0, 0.25, 0))) }
  const both = (side: Side): HandPose => touch(side, from(signOf(side) * 0.95, -0.12, -0.28), add(ahead, vec3(0, 0.1, 0)))
  return { left: both('left'), right: both('right') }
}

const gripStick = (item: Item, at: BonePose, yaw: number): Grips => {
  const { shape } = item
  if (shape.kind === 'rock') return NO_GRIPS
  const nodes = shape.limbs[0]!
  const size = item.scale
  const x = Math.max(-STICK.behind / size, (nodes.at(-1)!.x - nodes[0]!.x) * -STICK.most)
  const next = clamp(nodes.findIndex((node) => node.x > x), 1, nodes.length - 1)
  const [a, b] = [nodes[next - 1]!, nodes[next]!]
  const middle = lerp3(a, b, clamp((x - a.x) / (b.x - a.x), 0, 1))
  const axis = normalize(rotate(at.rotation, sub(b, a)))
  // From the right and a little from below, whatever the roll of the stick.
  const palm = add(scale(rightOf(yaw), -0.8), vec3(0, 0.6, 0))
  return { left: null, right: around('right', local(at, scale(middle, size)), axis, palm, a.r * size) }
}

const gripShovel = (at: BonePose, eyes: Vec3, yaw: number): Grips => {
  const axis = normalize(rotate(at.rotation, vec3(1, 0, 0)))
  const right = rightOf(yaw)
  const shoulder = add(eyes, add(scale(right, LEFT_SHOULDER.side), add(vec3(0, LEFT_SHOULDER.up, 0), scale(aheadOf(yaw), LEFT_SHOULDER.ahead))))
  const spots = SHOVEL_HANDS.left.map((x) => local(at, vec3(x, 0, 0)))
  const left = spots.find((spot) => length(sub(spot, shoulder)) < SHOVEL_HANDS.reach) ?? spots.at(-1)!
  const hold = (side: Side, palm: Vec3): HandPose => around(side, side === 'left' ? left : local(at, vec3(SHOVEL_HANDS.right, 0, 0)), axis, palm, SHOVEL.handle)
  // One hand pushes from above, the other one carries from below.
  return { right: hold('right', add(scale(right, -0.75), vec3(0, -0.5, 0))), left: hold('left', add(scale(right, 0.7), vec3(0, 0.6, 0))) }
}

/** How the hands hold a thing that is carried by a player with these eyes who looks along `yaw`. */
export const gripsOn = (item: Item, at: BonePose, eyes: Vec3, yaw: number): Grips =>
  item.shape.kind === 'rock' ? gripRock(item, at, yaw) : item.kind === 'shovel' ? gripShovel(at, eyes, yaw) : gripStick(item, at, yaw)

/** Both hands on something heavy that is pulled along: `anchor` is where it was grabbed. */
export const gripsWhilePulling = (anchor: Vec3, axis: Vec3, radius: number, yaw: number): Grips => {
  const right = rightOf(yaw)
  // The hands lie side by side on wood that points ahead, or across.
  const sideways = Math.abs(axis.x * right.x + axis.z * right.z) > 0.6
  const along = axis.x * aheadOf(yaw).x + axis.z * aheadOf(yaw).z < 0 ? scale(axis, -1) : axis
  const hold = (side: Side): HandPose => {
    const sign = signOf(side)
    if (sideways) return palmOn(side, add(anchor, add(scale(right, sign * 0.1), vec3(0, radius, 0))), vec3(0, -1, 0), aheadOf(yaw), radius, 0.9)
    return around(side, add(anchor, scale(along, sign * -0.06)), along, add(scale(right, -sign * 0.8), vec3(0, -0.5, 0)), radius)
  }
  return { left: hold('left'), right: hold('right') }
}

/** Both palms against a trunk; `push` moves them to and fro, metres. Hands that hold something stay out of it. */
export const gripsOnTree = (point: Vec3, yaw: number, push: number): Grips => {
  const [ahead, right] = [aheadOf(yaw), rightOf(yaw)]
  const [left, other] = SIDES.map((side): HandPose => {
    const out = signOf(side)
    const surface = add(point, add(scale(right, out * 0.085), add(vec3(0, side === 'left' ? 0.03 : -0.05, 0), scale(ahead, push))))
    return { ...palmOn(side, surface, ahead, add(vec3(0, 1, 0), scale(right, -out * 0.25)), 0.16), thumb: 0.1 }
  })
  return { left: left!, right: other! }
}

/** Hands that cannot get there stay within reach of the shoulder. */
export const withinReach = (hand: HandPose, shoulder: Vec3, reach: number): HandPose => {
  const way = sub(hand.position, shoulder)
  const far = length(way)
  return far <= reach ? hand : { ...hand, position: add(shoulder, scale(way, reach / far)) }
}
