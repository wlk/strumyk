import { clamp, ease } from '../../core/math'

/** Height of the ground above the place of a body: so far ahead of it and to its right, all in units of the body. */
export type Floor = (ahead: number, right: number) => number

/** How softly a back follows the ground below it, per second, and by how much faster for every length of the leg that it is off: it stays calm over bumps, and is in time for a bank. */
const FOLLOW = { calm: 7, off: 45 } as const
/** The ground is felt for at one place in this time, seconds: below a body it changes slowly, and to ask for its height takes time. */
const TOUCH = 1 / 120
/** It is felt for so far to each side, as a share of the length of the legs: feet close together would take every bump for a hillside. */
const ASIDE = 0.4
/** Nobody walks where it is steeper. Rise per run. */
const STEEPEST = 1
/**
 * What falls or rises more than this is a hole or a ledge and tells nothing about the slope: the other half of the ground below the body does. From
 * here to there it is believed less and less. `least`: if both halves are as steep as that, it is a slope after all.
 */
const LEDGE = { from: 1, to: 2, least: 0.02 } as const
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

/** The places where the ground is felt for, one after the other: along the middle of the body, where its way is, and beside it. */
const [FRONT, HIND, MIDDLE, RIGHT, LEFT] = [0, 1, 2, 3, 4]
const PLACES = 5

const trust = (slope: number): number => Math.max(LEDGE.least, clamp((LEDGE.to - Math.abs(slope)) / (LEDGE.to - LEDGE.from), 0, 1))
/** The slope of ground whose halves have these slopes: the mean, unless one of them is a hole or a ledge. */
const slopeOf = (a: number, b: number): number => {
  const [trustA, trustB] = [trust(a), trust(b)]
  return clamp((a * trustA + b * trustB) / (trustA + trustB), -STEEPEST, STEEPEST)
}
const middleOf = (a: number, b: number, c: number): number => Math.max(Math.min(a, b), Math.min(Math.max(a, b), c))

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
  private readonly felt = [0, 0, 0, 0, 0]
  private next = 0
  private isNew = true

  private readonly middle: number
  private readonly half: number
  private readonly wide: number

  /** How far ahead the front and the hind feet stand, and how far to the side; the length of the legs, and by how much they can get shorter. */
  constructor(private readonly front: number, private readonly hind: number, private readonly side: number, private readonly leg: number, private readonly folds: number) {
    this.middle = (front + hind) / 2
    this.half = (front - hind) / 2
    this.wide = Math.max(side, leg * ASIDE)
  }

  /** The body is somewhere else. */
  forget(): void { this.isNew = true }

  /** `standing` 0..1: how much of the body is carried by the legs. Who sits or lies has the ground right below, and is as steep as that. */
  feel(floor: Floor, dt: number, standing: number): void {
    const { felt, half, wide, isNew } = this
    for (let left = isNew ? PLACES : Math.min(PLACES, Math.ceil(dt / TOUCH)); left > 0; left--) {
      felt[this.next] = this.feltAt(floor, this.next)
      this.next = (this.next + 1) % PLACES
    }
    const [front, hind, middle, right, left] = [felt[FRONT]!, felt[HIND]!, felt[MIDDLE]!, felt[RIGHT]!, felt[LEFT]!]
    this.isNew = false
    const ahead = slopeOf((front - middle) / half, (middle - hind) / half)
    // Seen from both ends and from the middle: two of the three are right, wherever the hole is.
    const height = middleOf(front - ahead * half, hind + ahead * half, middle)
    const off = (Math.abs(height - this.height) + Math.abs(ahead - this.ahead) * half) / this.leg
    const soft = isNew ? 1 : ease(FOLLOW.calm + FOLLOW.off * off, dt)
    this.height += (height - this.height) * soft
    this.ahead += (ahead - this.ahead) * soft
    this.right += (slopeOf((right - middle) / wide, (middle - left) / wide) - this.right) * soft
    this.hold(this.folds * standing)
  }

  private feltAt(floor: Floor, place: number): number {
    if (place === FRONT) return floor(this.front, 0)
    if (place === HIND) return floor(this.hind, 0)
    return floor(this.middle, place === RIGHT ? this.wide : place === LEFT ? -this.wide : 0)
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

  /** Height of the slope on which the body is carried, without its bumps and holes. */
  at(ahead: number, right: number): number { return this.height + (ahead - this.middle) * this.ahead + right * this.right }

  /** So much higher than on a meadow this part of the back is held. */
  lift(ahead: number): number { return this.height + (ahead - this.middle) * (this.ahead - this.leftAhead) - this.sunk }

  /** So much further than on a meadow it is above the ground below it. */
  over(ahead: number, right: number): number { return -this.sunk - (ahead - this.middle) * this.leftAhead - right * this.leftRight }

  /** So many times longer than square to the ground is the way straight down to it: who lies on a slope is turned with it, about its rump. */
  get slant(): number { return Math.hypot(1, this.ahead, this.right) }

  /** 0 on level ground, 1 where it is as steep as it gets. */
  get steep(): number { return Math.min(1, Math.hypot(this.ahead, this.right) / STEEPEST) }
}
