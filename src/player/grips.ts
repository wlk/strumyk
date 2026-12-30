import { add, clamp, cross, fraction, length, normalize, scale, sub, vec3, type Vec3 } from '../core/math'
import { handTurn, mixBends, type FingerBends, type HandPose } from './handPose'
import { signOf, square, type BonePose, type Side } from './skeleton'
import { closedOn, laidOn, roundSurface } from './touch'

export type Grips = Readonly<Record<Side, HandPose | null>>
export const NO_GRIPS: Grips = Object.freeze({ left: null, right: null })

/** From the wrist to the middle of the palm, and half the thickness of a gloved hand, metres. */
const PALM = { along: 0.07, thick: 0.017 } as const
/**
 * Stones heavier than this take both hands, kilograms. Up to the second weight one arm holds them against the body for the moment
 * that the other hand needs to pack something.
 */
export const TWO_HANDED = 6
export const ONE_ARM = 15

/** A palm on a surface: `palm` is the direction into the thing, `fingers` roughly where the fingers point. */
export const palmOn = (side: Side, surface: Vec3, palm: Vec3, fingers: Vec3): BonePose => {
  const along = square(fingers, palm)
  return { position: sub(surface, add(scale(palm, PALM.thick), scale(along, PALM.along))), rotation: handTurn(side, along, palm) }
}

/** The end of a piece of wood that the thumb points to: ahead, and to the middle of the body. */
export const thumbSide = (side: Side): Vec3 => vec3(-0.8 * signOf(side), 0.1, -0.6)

/** A handle lies a little askew in the palm, as it does in a relaxed wrist: tangent of the angle. */
export const ASKEW = 0.45
/** A palm on something round that goes through the origin along `axis`. The thumb is on the side of `axis`. */
const palmAround = (side: Side, axis: Vec3, palm: Vec3, radius: number, askew: number): BonePose => {
  const facing = square(palm, axis)
  const across = scale(cross(facing, axis), signOf(side))
  return laidOn(side, palmOn(side, scale(facing, -radius), facing, normalize(add(across, scale(axis, askew)))), roundSurface(axis, radius))
}

/**
 * How fingers close around round things is worked out once for every thickness and for a few ways to lie askew in the palm. It
 * takes a tenth of a millisecond, too long for every picture. Steps between them in metres and tangents of angles, and how
 * many ways to lie askew there are at most.
 */
const TABLE = { radius: 0.0005, askew: 0.15, ways: 64 } as const
const fists = new Map<number, FingerBends>()
const fistAt = (side: Side, radius: number, askew: number): FingerBends => {
  const key = (radius * TABLE.ways + askew + TABLE.ways / 2) * 2 + (side === 'right' ? 1 : 0)
  const known = fists.get(key)
  if (known) return known
  const axis = vec3(1, 0, 0)
  const thick = radius * TABLE.radius
  const fist = closedOn(side, palmAround(side, axis, vec3(0, -1, 0), thick, askew * TABLE.askew), roundSurface(axis, thick))
  fists.set(key, fist)
  return fist
}
const fistAround = (side: Side, radius: number, askew: number): FingerBends => {
  const thick = Math.round(radius / TABLE.radius)
  const at = clamp(askew / TABLE.askew, -TABLE.ways / 2, TABLE.ways / 2 - 1)
  return mixBends(fistAt(side, thick, Math.floor(at)), fistAt(side, thick, Math.ceil(at)), fraction(at))
}

/** Around a handle that points along `axis`; the thumb is on the side of `axis`, the palm faces about `palm`. */
export const around = (side: Side, middle: Vec3, axis: Vec3, palm: Vec3, radius: number, askew = ASKEW): HandPose => {
  const hand = palmAround(side, axis, palm, radius, askew)
  return { ...hand, position: add(middle, hand.position), fingers: fistAround(side, radius, askew) }
}

/** Hands that cannot get there stay within reach of the shoulder. */
export const withinReach = (hand: HandPose, shoulder: Vec3, reach: number): HandPose => {
  const way = sub(hand.position, shoulder)
  const far = length(way)
  return far <= reach ? hand : { ...hand, position: add(shoulder, scale(way, reach / far)) }
}
