import { quatFromAxis, quatMultiply, rotate, sub, vec3, type Quat, type Vec3 } from '../core/math'
import type { Item } from '../physics/physicsWorld'
import { hullCorners } from '../world/shapes'

/** Rolling is tried in so many directions, by smaller and smaller angles, radians. The first one gets a stone over an edge that it could only just stand on. */
const TRIES = { ways: 12, angles: [0.2, 0.1, 0.05, 0.02] } as const
/** Lower by less than this is no lower, metres. */
const LOWER = 1e-5
const AXES = Array.from({ length: TRIES.ways }, (_, n) => vec3(Math.cos((n / TRIES.ways) * 2 * Math.PI), 0, Math.sin((n / TRIES.ways) * 2 * Math.PI)))

const lowestOf = (corners: readonly Vec3[], turn: Quat): number => Math.min(...corners.map((corner) => rotate(turn, corner).y))
/** So high above level ground is the origin of a stone that is turned like this and touches it, metres. */
export const lyingHeight = ({ shape, scale: size }: Item, turn: Quat): number | null => (shape.kind === 'rock' ? -lowestOf(hullCorners(shape, size), turn) : null)

/**
 * How a stone lies on level ground that is let go when it is turned like this: it rolls until its middle cannot get any lower. Laid
 * down in any other way it would roll off as soon as the hands open, up to a third of a metre.
 */
export const restingTurn = ({ shape, scale: size, body }: Item, turn: Quat): Quat => {
  if (shape.kind !== 'rock') return turn
  const middle = body.localCom()
  const corners = hullCorners(shape, size).map((corner): Vec3 => sub(corner, middle))
  /** The middle is so high above the ground. */
  const heightOf = (now: Quat): number => -lowestOf(corners, now)
  let [best, lowest] = [turn, heightOf(turn)]
  for (const angle of TRIES.angles) {
    for (let isLower = true; isLower;) {
      const tries = AXES.map((axis) => quatMultiply(quatFromAxis(axis, angle), best)).map((now) => ({ now, height: heightOf(now) }))
      const next = tries.reduce((a, b) => (b.height < a.height ? b : a))
      isLower = next.height < lowest - LOWER
      if (isLower) [best, lowest] = [next.now, next.height]
    }
  }
  return best
}
