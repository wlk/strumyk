import { clamp, ease } from '../../core/math'

/** Height of the ground above the place of a body: so far ahead of it and to its right, all in units of the body. */
export type Floor = (ahead: number, right: number) => number

/** How softly a back follows the ground below it, per second. */
const FOLLOW = 7
/** One corner is felt for in this time, seconds: the ground below a body changes slowly, and to ask for its height takes time. */
const CORNER = 1 / 60
/** The ground is felt for at least this far to each side, as a share of the length of the legs: feet close together would take every bump for a hillside. */
const ASIDE = 0.4
/** Nobody walks where it is steeper; a corner over a hole or a ledge tells nothing about the slope. Rise per run. */
const STEEPEST = 1
/**
 * A body takes over this share of the slope along its back, and stays nearly upright sideways. The rest is left to the legs, as long as that is no
 * more than this part of what they can fold: they still have to walk. So short legs tip further.
 */
const TIPS = { along: 0.86, sideways: 0.25, legs: 0.17 } as const
/**
 * It is carried lower on a slope: by this part of what legs can fold where it is as steep as anybody walks, because a foot has to reach further
 * down than up. And legs on the lower side are nearly straight at rest, so it is those on the upper side that bend: all of them, or this share.
 */
const LOWER = { careful: 0.24, sideways: 0.75 } as const

/** How the ground lies below a body with four feet, and how the body is held above it. */
export class Lie {
  /** Rise of the ground for one unit ahead, and for one to the right. */
  ahead = 0
  right = 0
  /** How far the body is tipped up in front, and over to its right side, radians. */
  pitch = 0
  roll = 0
  /** How much lower the body is carried than on a meadow. */
  private sunk = 0
  /** The rise ahead and to the right that is left to the legs. */
  private leftAhead = 0
  private leftRight = 0
  /** Of the ground in the middle between the feet. */
  private height = 0
  /** Front right, front left, hind right, hind left. */
  private readonly corners = [0, 0, 0, 0]
  private next = 0
  private isNew = true

  private readonly middle: number
  private readonly half: number

  /** How far ahead the front and the hind feet stand, and how far to the side; the length of the legs, and by how much they can get shorter. */
  constructor(private readonly front: number, private readonly hind: number, private readonly side: number, private readonly leg: number, private readonly folds: number) {
    this.middle = (front + hind) / 2
    this.half = (front - hind) / 2
  }

  /** The body is somewhere else. */
  forget(): void { this.isNew = true }

  /** `standing` 0..1: how much of the body is carried by the legs. Who sits or lies has the ground right below, and is as steep as that. */
  feel(floor: Floor, dt: number, standing: number): void {
    const { corners, front, hind, isNew } = this
    const wide = Math.max(this.side, this.leg * ASIDE)
    for (let left = isNew ? 4 : Math.min(4, Math.ceil(dt / CORNER)); left > 0; left--) {
      corners[this.next] = floor(this.next < 2 ? front : hind, this.next % 2 === 0 ? wide : -wide)
      this.next = (this.next + 1) % 4
    }
    const [a, b, c, d] = corners as [number, number, number, number]
    const soft = isNew ? 1 : ease(FOLLOW, dt)
    this.isNew = false
    this.height += ((a + b + c + d) / 4 - this.height) * soft
    this.ahead += (clamp((a + b - c - d) / (4 * this.half), -STEEPEST, STEEPEST) - this.ahead) * soft
    this.right += (clamp((a + c - b - d) / (4 * wide), -STEEPEST, STEEPEST) - this.right) * soft
    this.hold(this.folds * standing)
  }

  /** `folds`: how much shorter the legs can get. */
  private hold(folds: number): void {
    const { ahead, right, half, side } = this
    const most = folds * TIPS.legs
    this.leftAhead = clamp(ahead * (1 - TIPS.along), -most / half, most / half)
    this.leftRight = clamp(right * (1 - TIPS.sideways), -most / side, most / side)
    this.pitch = Math.atan(ahead - this.leftAhead)
    this.roll = -Math.atan(right - this.leftRight)
    this.sunk = LOWER.careful * this.steep * folds + Math.abs(this.leftAhead) * half + LOWER.sideways * Math.abs(this.leftRight) * side
  }

  /** So much higher than on a meadow this part of the back is held. */
  lift(ahead: number): number { return this.height + (ahead - this.middle) * (this.ahead - this.leftAhead) - this.sunk }

  /** So much further than on a meadow it is above the ground below it. */
  over(ahead: number, right: number): number { return -this.sunk - (ahead - this.middle) * this.leftAhead - right * this.leftRight }

  /** So many times longer than square to the ground is the way straight down to it: who lies on a slope is turned with it, about its rump. */
  get slant(): number { return Math.hypot(1, this.ahead, this.right) }

  /** 0 on level ground, 1 where it is as steep as it gets. */
  get steep(): number { return Math.min(1, Math.hypot(this.ahead, this.right) / STEEPEST) }
}
