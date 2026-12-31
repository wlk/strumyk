import { add, clamp, ease, lerp, lerp3, moveToward, quatFromAxis, quatFromYaw, quatInverse, quatMix, quatMultiply, rotate, scale, sub, turnBetween, vec3, type Quat, type Vec3 } from '../core/math'
import { between, createRandom, type Random } from '../core/random'
import { jointAt } from './head'
import { BODY, EYE, signOf, SIDES, type Bone, type BonePose, type Side } from './skeleton'

/** The eyes with the head held level, and which way their owner looks. */
export interface Looking { readonly level: Vec3; readonly yaw: number; readonly pitch: number }

/**
 * The neck does this share of a look up or down, as far as it bends, radians, and a moment later than the eyes: `rate` per second. To one side it
 * tilts no further than `tilt`: a head above a body that leans further than that is not level any more.
 */
const NECK = { share: 0.72, down: 1, up: 0.78, rate: 9, tilt: 0.6 } as const
/** Altogether a head is turned no further away from its chest than this, radians. */
const FURTHEST = 1.5
/** The eyes do the rest. They turn no further than this, radians. */
const EYES_TURN = 0.6
/** Whoever turns around looks there first: at what comes so many seconds later, and at most so far aside, radians. */
const AHEAD = { seconds: 0.12, most: 0.3, rate: 10 } as const
/** Eyes jump from one thing to the next: after so many seconds, up to so far to the side and up, radians, at this speed, radians per second. */
const GLANCE = { soonest: 0.6, latest: 3, aside: 0.1, up: 0.045, speed: 7 } as const
/** Seconds between two blinks, and those in which the lids close and open again. */
const BLINK = { soonest: 1.8, latest: 6, closing: 0.06, opening: 0.13 } as const
/** The upper lid goes along with the eye by this share, but only so far up and down. `closed` it lies on the lower one. Radians. */
export const LID = { share: 0.85, up: 0.16, down: 0.45, closed: 0.78 } as const

const [RIGHT, AHEAD_OF_FACE] = [vec3(1, 0, 0), vec3(0, 0, -1)]
const [WAIST, THROAT, JOINT] = [BODY.waist, BODY.throat, BODY.head].map((y) => vec3(0, y, 0)) as [Vec3, Vec3, Vec3]
const eyeOf = (side: Side): Vec3 => vec3(signOf(side) * EYE.x, EYE.y, -EYE.ahead)

/** Where a place of the upright person is on a bone whose joint is at `joint`. */
const placeOn = ({ position, rotation }: BonePose, joint: Vec3, place: Vec3): Vec3 => add(position, rotate(rotation, sub(place, joint)))
const turnedUp = (angle: number): Quat => quatFromAxis(RIGHT, angle)
/** Turned to the left and up. */
const turnedBy = (aside: number, up: number): Quat => quatMultiply(quatFromYaw(aside), turnedUp(up))
/** A head that is held level above this chest, as far as the neck tilts for that. */
const heldLevel = (head: Quat, chest: Quat): Quat => {
  const tilt = Math.asin(clamp(rotate(quatMultiply(quatInverse(chest), head), RIGHT).y, -1, 1))
  const tooFar = tilt - clamp(tilt, -NECK.tilt, NECK.tilt)
  return tooFar === 0 ? head : quatMultiply(head, quatFromAxis(AHEAD_OF_FACE, tooFar))
}
/**
 * A head on this chest, as far as the neck turns. Somebody who takes something and looks away from it has the chest behind them, in the end:
 * what is exactly there is as far away over one shoulder as over the other, so the head comes back to the front instead of flipping.
 */
const onNeck = (head: Quat, chest: Quat): Quat => {
  const { x, y, z, w } = quatMultiply(quatInverse(chest), head)
  const sin = Math.hypot(x, y, z)
  const far = 2 * Math.atan2(sin, Math.abs(w))
  if (far <= FURTHEST) return head
  const axis = scale(vec3(x, y, z), Math.sign(w || 1) / sin)
  return quatMultiply(chest, quatFromAxis(axis, FURTHEST * (Math.PI - far) / (Math.PI - FURTHEST)))
}
/** 0..1 */
const closedAfter = (time: number): number => (time < BLINK.closing ? time / BLINK.closing : Math.max(0, 1 - (time - BLINK.closing) / BLINK.opening))

/** Head, eyes and lids of somebody who looks around. `seed`: no two people blink at the same moments. */
export class HeadMotion {
  private readonly random: Random
  /** Pitch of the head, and the direction of the view, in the last picture. */
  private pitch: number | null = null
  private yaw: number | null = null
  /** How far the eyes are ahead of a turn, radians. */
  private lead = 0
  /** How far the eyes look beside the view, to the left (x) and up (y), and where they are going: radians. */
  private glance = vec3(0, 0, 0)
  private goal = vec3(0, 0, 0)
  private untilGlance: number
  private untilBlink: number

  constructor(seed = 0) {
    this.random = createRandom(seed)
    this.untilGlance = between(this.random, GLANCE.soonest, GLANCE.latest)
    this.untilBlink = between(this.random, BLINK.soonest, BLINK.latest)
  }

  /** The bones above this chest. */
  update({ level, yaw, pitch }: Looking, chest: BonePose, dt: number): readonly (readonly [Bone, BonePose])[] {
    const nod = this.nodded(pitch, dt)
    const head: BonePose = { position: jointAt(level, yaw, nod), rotation: onNeck(heldLevel(quatMultiply(quatFromYaw(yaw), turnedUp(nod)), chest.rotation), chest.rotation) }
    const { x, y } = this.glanced(dt)
    const [aside, up] = [clamp(this.turning(yaw, dt) + x, -EYES_TURN, EYES_TURN), clamp(pitch - nod + y, -EYES_TURN, EYES_TURN)]
    const lid = lerp(clamp(up * LID.share, -LID.down, LID.up), -LID.closed, this.blinked(dt))
    const [eyes, lids] = [quatMultiply(head.rotation, turnedBy(aside, up)), quatMultiply(head.rotation, turnedUp(lid))]
    return [
      ['neck', { position: lerp3(placeOn(chest, WAIST, THROAT), placeOn(head, JOINT, THROAT), 0.5), rotation: quatMix(chest.rotation, head.rotation, 0.5) }],
      ['head', head],
      ...SIDES.flatMap((side): (readonly [Bone, BonePose])[] => {
        const position = placeOn(head, JOINT, eyeOf(side))
        return [[`${side}:eye`, { position, rotation: eyes }], [`${side}:lid`, { position, rotation: lids }]]
      }),
    ]
  }

  private nodded(pitch: number, dt: number): number {
    const wanted = clamp(pitch * NECK.share, -NECK.down, NECK.up)
    this.pitch = this.pitch === null ? wanted : lerp(this.pitch, wanted, ease(NECK.rate, dt))
    return this.pitch
  }

  private turning(yaw: number, dt: number): number {
    const speed = this.yaw === null || dt === 0 ? 0 : turnBetween(this.yaw, yaw) / dt
    this.yaw = yaw
    this.lead = lerp(this.lead, clamp(speed * AHEAD.seconds, -AHEAD.most, AHEAD.most), ease(AHEAD.rate, dt))
    return this.lead
  }

  private glanced(dt: number): Vec3 {
    this.untilGlance -= dt
    if (this.untilGlance < 0) {
      this.goal = vec3(between(this.random, -GLANCE.aside, GLANCE.aside), between(this.random, -GLANCE.up, GLANCE.up), 0)
      this.untilGlance = between(this.random, GLANCE.soonest, GLANCE.latest)
    }
    this.glance = moveToward(this.glance, this.goal, GLANCE.speed * dt)
    return this.glance
  }

  /** How far the eyes are closed, 0..1. Below zero the time until the next blink is the time since the last one began. */
  private blinked(dt: number): number {
    this.untilBlink -= dt
    if (this.untilBlink < -BLINK.closing - BLINK.opening) this.untilBlink = between(this.random, BLINK.soonest, BLINK.latest)
    return this.untilBlink < 0 ? closedAfter(-this.untilBlink) : 0
  }
}
