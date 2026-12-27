import { clamp, length, minimumJerk, scale, smoothstep, sub, vec3, type Quat, type Vec3 } from '../core/math'
import { FOLLOW_SECONDS, followOf, followThrough, type Follow } from './followThrough'
import { mixHands, placedAt, seenFrom, type HandPose } from './handPose'
import { approach, type Thing } from './reach'
import type { Side } from './skeleton'

/** Seconds to get onto something that is right there, for example with the second hand, and more of them for every metre. */
const GRAB = { least: 0.18, perMetre: 0.35 } as const
/** Seconds to let go. */
const RELEASE_SECONDS = 0.32
/** Shares of the way to a thing: the arm is that of somebody who holds it from here on, and in between the wrist turns to where it has to be. */
const ON_ITS_WAY = { arm: 0.6, wrist: { from: 0.4, to: 0.86 } } as const
/** Share of the time after which the wrist of a hand that lets go is free again. */
const WRIST_LOOSENS = 0.12
/** After a throw this last share of the time brings the hand back to where it rests. */
const COMES_BACK = 0.5
/** A hand that is suddenly this much further back on its way, or ahead, begins again. */
const SKIPPED = { back: 0.1, ahead: 0.5 } as const
/** A hand that joins the other one when more than this share of the way should be done has to catch up. */
const LATE = 0.2
/** A hand slides and turns on what it holds, but not faster than this: then it lets go for a moment and takes it in the other way. m/s and rad/s. */
const REGRIPS = { sliding: 8, turning: 30 } as const
/** An elbow does not change between hanging and holding faster than this, per second. */
const ELBOW_RATE = 7

/** What a hand should do at the moment. */
export interface HandGoal {
  readonly side: Side
  /** The hand of an arm that does nothing, with the direction of its elbow. */
  readonly free: HandPose
  readonly grip: HandPose | null
  /** What it is on, or on its way to. If this is something else, the hand has to get there from where it is. */
  readonly thing: Thing | null
  /** How far it is on its way, 0..1. */
  readonly reach: number
  /** The other hand does not do the same. */
  readonly alone: boolean
  readonly eyes: Vec3
  readonly camera: Quat
}
/** The hand in this picture. */
export interface HandNow {
  readonly hand: HandPose
  /** 0..1: how much the arm is that of somebody who holds something, and how free the wrist is to turn the way that is comfortable. */
  readonly weight: number
  readonly loose: number
}

interface Motion {
  readonly what: Thing['what'] | null
  /** The last grip and the hand as it was drawn last, seen from the thing. */
  readonly on: HandPose | null
  readonly shownOn: HandPose | null
  readonly isBusy: boolean
  readonly reach: number
  /** The hand as it was drawn last, and its speed in m/s. Seen from the camera. */
  readonly shown: HandPose
  readonly velocity: Vec3
  /** Where the hand held on, and whether that place moved: nobody throws a trunk that they push themselves away from. */
  readonly hold: Vec3 | null
  readonly moves: boolean
  /**
   * Where it was when it began what it does now, seconds since then, and how many it needs to catch up if it began late. Seen from
   * the camera, or from the thing if it only takes that in another way: then it goes along with it.
   */
  readonly from: HandPose
  readonly goesAlong: boolean
  readonly since: number
  readonly late: number
  /** It has thrown something. */
  readonly follow: Follow | null
  readonly weight: number
  readonly loose: number
}
const RESTING = vec3(0, 0, 0)
/** Closer to the wish, but not too fast. */
const toward = (now: number, wish: number, most: number): number => now + clamp(wish - now, -most, most)

const secondsTo = (grip: HandPose, from: HandPose): number => GRAB.least + GRAB.perMetre * length(sub(grip.position, from.position))
const angleBetween = (a: Quat, b: Quat): number => 2 * Math.acos(clamp(Math.abs(a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w), 0, 1))
const regrips = (before: HandPose, now: HandPose, dt: number): boolean =>
  length(sub(now.position, before.position)) > REGRIPS.sliding * dt || angleBetween(before.rotation, now.rotation) > REGRIPS.turning * dt

/** Where the hand was when it began, in the world. */
const startOf = ({ from, goesAlong }: Pick<Motion, 'from' | 'goesAlong'>, { thing, eyes, camera }: HandGoal): HandPose =>
  goesAlong && thing ? placedAt(thing.at.position, thing.at.rotation, from) : placedAt(eyes, camera, from)

/** A hand from picture to picture: it never jumps from one thing to another, whatever it is told to do. */
export class HandMotion {
  private motion: Motion | null = null

  /** It holds something, or reaches for it. */
  get isBusy(): boolean { return this.motion?.isBusy ?? false }

  update(goal: HandGoal, dt: number): HandNow {
    const { grip, thing, reach, eyes, camera, free } = goal
    const [what, on] = [thing?.what ?? null, thing && grip && seenFrom(thing.at.position, thing.at.rotation, grip)]
    const resting = seenFrom(eyes, camera, free)
    const before: Motion = this.motion ?? { what: null, on: null, shownOn: null, isBusy: false, reach: 1, shown: resting, velocity: RESTING, hold: null, moves: false, from: resting, goesAlong: false, since: Infinity, late: 0, follow: null, weight: 0, loose: 1 }
    const skipped = reach < before.reach - SKIPPED.back || reach > before.reach + SKIPPED.ahead
    const isOther = what !== before.what || skipped
    const again = !isOther && !!on && !!before.on && regrips(before.on, on, dt)
    const begins = grip ? !before.isBusy || isOther || again : before.isBusy
    const start = again && before.reach >= 1 && before.shownOn ? { from: before.shownOn, goesAlong: true } : { from: before.shown, goesAlong: false }
    // The last picture is already one step ago.
    const now = begins ? { ...before, ...start, since: dt, late: grip && reach > LATE ? secondsTo(grip, startOf(start, goal)) : 0, follow: null } : { ...before, since: before.since + dt }
    const follow = begins && !grip && before.reach >= 1 && before.moves ? followOf(before.shown, before.velocity, goal.alone) : now.follow
    const { hand, weight, loose } = grip ? this.on(grip, now, goal) : this.off({ ...now, follow }, goal)
    const shown = seenFrom(eyes, camera, hand)
    const eased = { weight: toward(before.weight, weight, ELBOW_RATE * dt), loose: toward(before.loose, loose, ELBOW_RATE * dt) }
    const hold = grip?.position ?? null
    this.motion = {
      ...now, ...eased, what, on, shownOn: thing && seenFrom(thing.at.position, thing.at.rotation, hand), follow, hold, moves: !!hold && !!before.hold && length(sub(hold, before.hold)) > 0, isBusy: grip !== null, reach: grip ? reach : 1, shown, velocity: dt > 0 ? scale(sub(shown.position, before.shown.position), 1 / dt) : before.velocity,
    }
    return { hand, ...eased }
  }

  /** On something, or on its way from wherever it was. */
  private on(grip: HandPose, motion: Motion, whole: HandGoal): HandNow {
    const [{ since, late }, { side, reach }] = [motion, whole]
    const start = startOf(motion, whole)
    const goal = reach < 1 ? approach(side, start, grip, reach) : grip
    const caughtUp = since < late ? minimumJerk(since / late) : 1
    return { hand: caughtUp < 1 ? mixHands(start, goal, caughtUp) : goal, weight: smoothstep(0, ON_ITS_WAY.arm, reach), loose: 1 - smoothstep(ON_ITS_WAY.wrist.from, ON_ITS_WAY.wrist.to, reach) }
  }

  /** From what was held back to nothing. After a throw the hand first goes on, and then down across the body. */
  private off({ from, since, follow }: Motion, { side, free, eyes, camera }: HandGoal): HandNow {
    const left = 1 - since / (follow ? FOLLOW_SECONDS : RELEASE_SECONDS)
    if (left <= 0) return { hand: free, weight: 0, loose: 1 }
    const going = follow ? followThrough(side, follow, since) : from
    return { hand: mixHands(free, placedAt(eyes, camera, going), smoothstep(0, follow ? COMES_BACK : 1, left)), weight: left, loose: smoothstep(0, WRIST_LOOSENS, 1 - left) }
  }
}
