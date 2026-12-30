import { dot, levelLength, turnBetween, type Vec3 } from '../core/math'
import { rightOf } from './head'

/** The hips turn no further than until the feet are this close to each other, seen from them: metres. Beyond that the legs would cross. */
const UNCROSSED = 0.1

/**
 * As far from one direction of the hips toward another as two feet stay side by side, seen from them: `between` leads from the left
 * one to the right one. Radians.
 */
export const besideEachOther = (between: Vec3, from: number, to: number): number => {
  const apart = (yaw: number): number => dot(between, rightOf(yaw))
  const [before, after] = [apart(from), apart(to)]
  if (after >= UNCROSSED || after >= before) return to
  const far = levelLength(between)
  if (before <= UNCROSSED || far <= UNCROSSED) return from
  // Seen from this direction the feet are exactly side by side.
  const beside = Math.atan2(-between.z, between.x)
  return from + turnBetween(from, beside + Math.sign(turnBetween(beside, to)) * Math.acos(UNCROSSED / far))
}
