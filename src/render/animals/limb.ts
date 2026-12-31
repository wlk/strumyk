import { lerp } from '../../core/math'
import type { Point } from './shells'

/**
 * How a leg gets shorter: radians at its middle and its lower joint for one radian of folding. Above 0 the part below
 * the joint swings forward. On the ground a leg carries weight, lifted it is tucked away.
 */
export interface Folding { readonly ground: readonly [middle: number, lower: number]; readonly lifted: readonly [middle: number, lower: number] }

/** The wrist stays straight under the weight and folds back when the foot is lifted. */
export const FRONT: Folding = { ground: [1, 0], lifted: [0.55, -1.3] }
/** Knee and heel bend against each other, in every step. */
export const HIND: Folding = { ground: [-0.6, 0.5], lifted: [-0.75, 0.8] }

/** Folding is looked for between these, radians, in steps of this size. */
const RANGE = { open: -2, closed: 2.6, step: 0.02 } as const
/** No joint bends further than this, radians: there the bones below it touch those above. */
const BENT = 2.8
/** A leg is never stretched out all the way: a straight one snaps when it has to give. Part of the way from rest to straight. */
const STRETCH = 0.92
/** Halvings on the way to the folding that fits: finer than anybody could see. */
const ROUNDS = 14

/** Bends of the three upper joints of a leg, radians. */
export interface Bends { top: number; middle: number; lower: number }

/**
 * A leg of three bones in the plane in which it swings, x ahead and y up. Given a place for its lowest joint, it finds
 * the bends that reach it: folded just as much as the distance asks for, never straight or beyond.
 */
export class Limb {
  /** The longest it gets while it carries weight, and the shortest that it can always fold to, metres. */
  readonly reach: number
  readonly folded: number
  private readonly bones: readonly [ax: number, ay: number, bx: number, by: number, cx: number, cy: number]
  private readonly open: readonly [ground: number, lifted: number]
  private readonly closed: readonly [ground: number, lifted: number]
  private endX = 0
  private endY = 0

  constructor(joints: readonly [Point, Point, Point, Point], private readonly folding: Folding) {
    const [a, b, c, d] = joints
    this.bones = [b[0] - a[0], b[1] - a[1], c[0] - b[0], c[1] - b[1], d[0] - c[0], d[1] - c[1]]
    const [ground, lifted] = [this.limits(folding.ground), this.limits(folding.lifted)]
    this.open = [ground[0], lifted[0]]
    this.closed = [ground[1], lifted[1]]
    this.reach = this.lengthAt(this.open[0], ...folding.ground)
    this.folded = Math.max(this.lengthAt(this.closed[0], ...folding.ground), this.lengthAt(this.closed[1], ...folding.lifted))
  }

  /** `lifted` 0..1: how much of the weight is off the foot. Writes into `bends`. */
  solve(x: number, y: number, lifted: number, bends: Bends): void {
    const { ground, lifted: tucked } = this.folding
    const middle = lerp(ground[0], tucked[0], lifted)
    const lower = lerp(ground[1], tucked[1], lifted)
    const wanted = Math.hypot(x, y)
    let open = lerp(this.open[0], this.open[1], lifted)
    let closed = lerp(this.closed[0], this.closed[1], lifted)
    for (let n = 0; n < ROUNDS; n++) {
      const fold = (open + closed) / 2
      if (this.lengthAt(fold, middle, lower) > wanted) open = fold
      else closed = fold
    }
    const fold = (open + closed) / 2
    this.lengthAt(fold, middle, lower)
    bends.middle = fold * middle
    bends.lower = fold * lower
    bends.top = Math.atan2(y, x) - Math.atan2(this.endY, this.endX)
    if (bends.top > Math.PI) bends.top -= Math.PI * 2
    if (bends.top < -Math.PI) bends.top += Math.PI * 2
  }

  /** Between which foldings the leg gets shorter all the way: from as straight as it may be to folded up. */
  private limits([middle, lower]: readonly [number, number]): readonly [open: number, closed: number] {
    const longer = (from: number, by: number): boolean => this.lengthAt(from + by, middle, lower) > this.lengthAt(from, middle, lower)
    let open = 0
    while (open > RANGE.open && longer(open, -RANGE.step)) open -= RANGE.step
    // Some stand with a joint bent the other way: folding straightens it first.
    while (open >= 0 && open < RANGE.closed && longer(open, RANGE.step)) open += RANGE.step
    let closed = Math.max(0, open)
    const most = Math.min(RANGE.closed, BENT / Math.max(Math.abs(middle), Math.abs(lower)))
    while (closed < most && !longer(closed, RANGE.step)) closed += RANGE.step
    return [open < 0 ? open * STRETCH : open, closed]
  }

  /** Distance from the top joint to the lowest one. Remembers where the lowest one is. */
  private lengthAt(fold: number, middle: number, lower: number): number {
    const { bones } = this
    const sinLower = Math.sin(fold * lower)
    const cosLower = Math.cos(fold * lower)
    const sinMiddle = Math.sin(fold * middle)
    const cosMiddle = Math.cos(fold * middle)
    const ex = bones[2] + cosLower * bones[4] - sinLower * bones[5]
    const ey = bones[3] + sinLower * bones[4] + cosLower * bones[5]
    this.endX = bones[0] + cosMiddle * ex - sinMiddle * ey
    this.endY = bones[1] + sinMiddle * ex + cosMiddle * ey
    return Math.hypot(this.endX, this.endY)
  }
}
