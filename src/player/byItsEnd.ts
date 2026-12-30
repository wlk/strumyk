import { add, clamp, lerp, rotate, scale, smoothstep, type Vec3 } from '../core/math'
import type { Item } from '../physics/physicsWorld'
import type { WoodShape } from '../world/itemShapes'

const GRAVITY = 9.81
/**
 * Newtons. `arms`: what somebody carries who walks, and `perKilogram`, so that light wood is not torn up. For one end of a trunk legs
 * and back help, up to `all`. That is never more than this `share` of its weight: the other end stays on the ground.
 */
const STRENGTH = { arms: 380, all: 1750, perKilogram: 60, share: 0.85 } as const
/**
 * Between the place where wood is balanced and its end, as a share of the way: hands closer to the balance than `level` keep it level,
 * and beyond `hangs` the other end hangs down. In between it is a bit of both.
 */
const HELD = { level: 0.3, hangs: 0.5 } as const
/** Nobody takes a trunk that is too heavy to be carried closer to its middle than this, as a share of the same way. */
const TOO_HEAVY = 0.6
/** But no further from where they wanted to have it than this, metres: they would have to lean far to the side. */
const FURTHER = 0.3
/** Short wood is not held higher than so that it slopes like this, as the sine of the angle: its other end stays on the ground. */
const STEEPEST = 0.72

/** How wood hangs in the hands that hold it at one place. */
export interface Hanging {
  /** 0: they hold it where it is balanced, 1: by one end. */
  readonly share: number
  /** The other end, seen from the wood, and how far it is from the hands, metres. */
  readonly end: Vec3
  readonly long: number
}

export const canBeCarried = ({ mass }: Item): boolean => mass * GRAVITY < STRENGTH.arms
/** How strongly two hands pull at wood of this mass, newtons. */
export const strengthFor = (mass: number): number =>
  Math.min(mass * STRENGTH.perKilogram, clamp(mass * GRAVITY * STRENGTH.share, STRENGTH.arms, STRENGTH.all))

/** Which end of the wood: that of its positive x, or the other one. */
type End = 1 | -1
/** Seen from the wood, metres. */
const endOf = ({ limbs }: WoodShape, size: number, end: End): Vec3 => scale(limbs[0]!.at(end > 0 ? -1 : 0)!, size)

/** Where people take a trunk that nobody can carry, if they want to have it at `x`: closer to this end, where only half of it is to be lifted. */
export const towardEnd = ({ body, scale: size }: Item, shape: WoodShape, x: number, end: End): number => {
  const balance = body.localCom().x
  const least = balance + (endOf(shape, size, end).x - balance) * TOO_HEAVY
  return x + end * clamp((least - x) * end, 0, FURTHER)
}

export const hangingFrom = ({ body, scale: size }: Item, shape: WoodShape, x: number): Hanging => {
  const balance = body.localCom().x
  const [near, far] = x < balance ? [endOf(shape, size, -1), endOf(shape, size, 1)] : [endOf(shape, size, 1), endOf(shape, size, -1)]
  return { share: smoothstep(HELD.level, HELD.hangs, (x - balance) / (near.x - balance)), end: far, long: Math.abs(far.x - x) }
}

/** The height at which the hands want to have it, if they would hold it at `height` otherwise: `straight` with arms that hang down. */
export const heightOf = ({ share, end, long }: Hanging, { body }: Item, height: number, straight: number): number => {
  if (share <= 0) return height
  const ground = add(body.translation(), rotate(body.rotation(), end)).y
  return lerp(height, Math.min(straight, ground + long * STEEPEST), share)
}
