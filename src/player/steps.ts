import { lerp } from '../core/math'
import { FACING_AHEAD, facingOn, type Facing } from './facing'
import { landingAt, WALKING } from './gait'
import type { Side } from './skeleton'
import { sizeAt, stepLength, swayOf, swingingAt, swingingBetween, swungOn, type Stride, type Sway, type Swinging } from './sway'

/** Slower than this the player stands with both feet side by side, m/s. That is the middle of a step: the first one after a rest is only half as long. */
const STANDING = 0.12
const SIDE_BY_SIDE = 0.5
/** The body that swings only this much more than it will in the end shows no jerk when the step begins anew, 0..1. */
const CALM = 0.1
/** The first step is as long as others at this speed, m/s. */
const SETTING_OFF = 2.1
/** One, but for the last digits. In the air a step comes no further than this: the foot waits for the ground. */
const COMPLETE = 1 - 1e-6
const WAITING = 1 - 1e-5
/** Whoever sets off further to one side than this does so with the foot of that side: share of the way, 0..1. */
const TO_THE_SIDE = 0.3
/** Only a body that swings less than this with its steps can begin with the other foot without a jolt of the view, 0..1. */
const STILL = 0.2
/** After this part of a step the foot in the air has passed the one that stands, and is ahead of it, 0..1. */
const PASSING = 0.5

/** What the player has done since the last movement. */
export interface Walked {
  /** From the very beginning until now, metres. */
  readonly distance: number
  readonly speed: number
  /** 1 for somebody who walks where they look, 0 to the side, -1 backwards. */
  readonly forward: number
  /** 1 for somebody who walks to their right, -1 to their left. */
  readonly aside: number
  readonly grounded: boolean
}
/** The step of somebody who kicks goes on with the leg, and not with the way. */
export interface DrivenStep {
  /** This leg kicks. */
  readonly side: Side
  /** So much of what was left of the step was done just now, 0..1, or null if the leg is only on its way back. */
  readonly share: number | null
  /** They set off again afterwards, with the speed that they want to have, m/s. */
  readonly pace: number
}

/** Counts the steps of a walk. */
export class Steps {
  private length = stepLength(SETTING_OFF)
  /** This step is at least as long as others at this speed, m/s. */
  private least: number = SETTING_OFF
  /** How much of the step that is being made is done, 0..1, and how far the player had walked then, metres. */
  private progress = 0
  private walked = 0
  /** Steps that were complete before the last movement, with the part of the next one. */
  private before: number
  /** They were as good as standing a moment ago: whoever sets off again may choose the foot. */
  private slow = true
  /** Which way round they walk to the side. Decided here, with the steps of the simulation, and not by whoever draws them. */
  private facing: Facing = FACING_AHEAD
  /** How the head swings with the steps, now and one movement ago. */
  private swinging: readonly [now: Swinging, before: Swinging] = [swingingAt(0), swingingAt(0)]

  /** `count`: so many steps were made already. */
  constructor(private count = 0) { this.before = count }

  /** The step that is being made. */
  get stride(): Stride { return { count: this.count, length: this.length, progress: this.progress, backwards: this.facing.backwards } }
  /** `alpha`: a moment between the last two movements, 0..1. */
  strideAt(alpha: number): Stride {
    const steps = lerp(this.before, this.count + this.progress, alpha)
    return { count: Math.floor(steps), progress: steps % 1, length: this.length, backwards: this.facing.backwards }
  }
  swayAt(alpha: number): Sway {
    const [now, before] = this.swinging
    return swayOf(this.strideAt(alpha), swingingBetween(before, now, alpha))
  }

  /** One movement later. Tells whether a foot has come down. */
  update({ distance, speed, forward, aside, grounded }: Walked, kick: DrivenStep | null, dt: number): boolean {
    // A jump is nothing but a long step.
    const way = grounded ? distance - this.walked : speed * dt
    this.walked = distance
    this.before = this.count + this.progress
    this.swinging = [swungOn(this.swinging[0], speed, grounded, dt), this.swinging[0]]
    const [felt] = this.swinging
    const driven = kick?.share ?? null
    // Something small that is in the way for a moment makes nobody take a tiny step.
    const longest = (): number => stepLength(Math.max(speed, felt.speed.at, this.least), forward)
    // But whoever slows down does not end a long one in slow motion.
    this.length = Math.min(this.length, longest())
    if (speed < WALKING.from) this.slow = true
    else if (this.slow) this.setOff(kick || felt.size.at > STILL ? 0 : aside)
    const ahead = landingAt(this.progress < PASSING ? this.count : this.count + 1)
    this.facing = facingOn(this.facing, this.slow ? null : Math.atan2(-aside, forward), ahead, dt)
    if (speed < STANDING && felt.size.at < sizeAt(speed) + CALM) this.stand(kick)
    else this.progress = driven === null ? this.progress + way / this.length : lerp(this.progress, 1, driven)
    if (!grounded) this.progress = Math.min(this.progress, WAITING)
    if (this.progress < COMPLETE) return false
    // The movement did not end just when the foot came down: the rest of it belongs to the next step.
    const rest = Math.max(0, this.progress - 1) * this.length
    this.least = driven === null || !kick ? 0 : Math.min(SETTING_OFF, kick.pace)
    this.length = longest()
    this.progress = rest / this.length
    this.count++
    return true
  }

  private stand(kick: DrivenStep | null): void {
    // The leg that kicks makes the next step.
    if (kick && landingAt(this.count + 1) !== kick.side) this.count++
    this.least = SETTING_OFF
    this.length = stepLength(SETTING_OFF)
    this.progress = SIDE_BY_SIDE
    this.before = this.count + SIDE_BY_SIDE
  }

  /** The first step to one side is made by the foot of that side: the other one would have to cross it. Not while the body still swings with other steps. */
  private setOff(aside: number): void {
    this.slow = false
    if (Math.abs(aside) < TO_THE_SIDE || landingAt(this.count + 1) === (aside > 0 ? 'right' : 'left')) return
    this.count++
    this.before++
  }
}
