import { add, clamp, clamp01, cross, ease, length, lerp, lerp3, levelLength, normalize, pulled, quatFromAxis, quatFromYaw, quatInverse, quatMultiply, rotate, scale, sub, turnBetween, vec3, type Moving, type Muscles, type Vec3 } from '../core/math'
import { armFrom, lowness, movedToward, movingArm, type ArmAngles, type Manner } from './armPose'
import { elbowBehindBack } from './behindBack'
import { elbowOf, HANGING_ELBOW } from './carrying'
import type { Touched } from './footing'
import { FreeHand } from './freeHand'
import { Gait, type FootPose, type Walk } from './gait'
import { withinReach, type Grips } from './grips'
import { HandMotion } from './handMotion'
import { fingersOf } from './handPose'
import { aheadOf, eyesAt } from './head'
import { HeadMotion } from './headPose'
import { kickedBody, NOT_KICKING, type Swing } from './kickPose'
import { onLap } from './lap'
import { aboveFolded, legPose, lowered, rollToReach, tilted, type Leg, type LegState } from './legPose'
import { LookingAround } from './lookingAround'
import { leanDuring } from './ontoTrunk'
import type { Reaching, Things } from './reach'
import type { Seated } from './sitting'
import { bend, boneAlong, FOREARM, hingeOn, signOf, SIDES, UPPER_ARM, type Bone, type BonePose, type FigurePose, type Hinge, type Side } from './skeleton'
import { sizeAt, swayOf, swingingAt, swungOn, SWINGING } from './sway'
import { aboveBank, bankFelt, belowHips, bentAbove, bentDown, bentOn, NECK, NOT_TURNED, reachWith, seatedSpine, socketOf, spineOf, trunkAlong, turnToward, twistedOn, type TrunkPosture, type Turned, type Twist } from './trunk'
import { easedPole, handFrom, possible, straightHand, wristOf, wristOn, type Wrist } from './wrist'

export type { Swing } from './kickPose'

export interface Posture extends Walk {
  /** Eyes of the player with the head held level, metres in the world. */
  readonly level: Vec3
  readonly pitch: number
  readonly grips: Grips
  /** Free way ahead of the chest, metres. */
  readonly free: number
  readonly touched: Touched
  readonly kick: Swing | null
  /** What the hands are on, and those that are still on their way to it. */
  readonly things: Things
  readonly reaching: Reaching
  /** 0..1: the right arm is drawn back for a throw, and the left one points ahead. */
  readonly drawn: number
  /** The shoulders are turned to the left by this, as in a throw, radians. */
  readonly twist: number
  /** 0..1: bends with the back instead of the knees, for something light. */
  readonly stoop: number
  /** What the arms carry in front of the body, or what pulls at them, kilograms. */
  readonly load: number
}

/** A shoulder gives way this far before the hand has to let go, metres. */
const SHOULDER_GIVES = 0.17
const ARM = (UPPER_ARM + FOREARM) * 0.985
/** Breathing lifts the shoulders, and the arms are never quite still: metres, radians, and turns per second. */
const BREATH = { shoulders: 0.0045, arms: 0.008, rate: 0.24, sway: 0.009, swayRate: 0.13 } as const
/** Closer to a trunk than this the hands are drawn back, metres. */
const ROOM = { needed: 0.62, least: 0.18 } as const
/** Arms that go by the view, to point along it or to hang lower for somebody who looks down, follow it a little later than the head. */
const FOLLOW_RATE = 14
const AIR_RATE = 9
const AIM_RATE = 15
const CRAMPED_RATE = 10
/** No foot rolls faster than this onto its toes or its heel, radians per second. */
const ROLL_RATE = 16
/** The waist lets the hips sink and rise no faster than this when a foot lands or leaves the ground, m/s. */
const SINK_RATE = 1.5
/**
 * An elbow swings around the line from the shoulder to the wrist no faster than this, not even where two places are as good for it: radians
 * per second, and per second squared.
 */
const ELBOW: Muscles = { most: 14, push: 400 }
/** The chest turns toward what a hand reaches for, and back again, no faster than this: share of the way per second. */
const TURN_RATE = 9
/** A shoulder that goes along with its hand: toward this point, by how much of the way, 0..1. */
interface Along { readonly target: Vec3; readonly weight: number }
const NOT_ALONG: Along = { target: vec3(0, 0, 0), weight: 0 }

/** From the way the player moves to the pose of the whole body. */
export class Figure {
  private readonly gait = new Gait()
  private readonly hands: Readonly<Record<Side, HandMotion>> = { left: new HandMotion(), right: new HandMotion() }
  private readonly idle: Readonly<Record<Side, FreeHand>> = { left: new FreeHand(), right: new FreeHand() }
  private along: Readonly<Record<Side, Along>> = { left: NOT_ALONG, right: NOT_ALONG }
  /** How far the hips have sunk below the place that the back has for them, metres. */
  private sunk = 0
  /** How far the feet roll so that the legs reach them, radians. */
  private rolls: Readonly<Record<Side, number>> = { left: 0, right: 0 }
  private legs: Readonly<Partial<Record<Side, LegState>>> = {}
  /** Arms that have nothing to do. */
  private arms: Partial<Record<Side, ArmAngles>> = {}
  /** Where the elbows point, seen from the chest. */
  private elbows: Readonly<Partial<Record<Side, Hinge>>> = {}
  private wrists: Readonly<Partial<Record<Side, Wrist>>> = {}
  /** Speed as the upper body feels it, m/s, and what the steps make of it. */
  private motion = vec3(0, 0, 0)
  private swinging = swingingAt(0)
  /** Direction of the back in the last picture. */
  private spine: Vec3 | null = null
  private turned: Turned = NOT_TURNED
  private twist: Twist | null = null
  /** How high above the feet the hips of somebody who crouches have to be, metres, or null: nobody else comes down to a bank, or to their own heels. */
  private least: number | null = null
  private pelvis: BonePose | null = null
  private cramped = 0
  private air = 0
  private aiming: Moving = { at: 0, speed: 0 }
  private clock = 0
  /** Pitch of the view that the arms have followed so far. */
  private pitch: number | null = null
  private readonly head: HeadMotion
  private readonly around = new LookingAround()

  /** `seed`: people blink and look around at moments of their own. `manner`: how they hold arms that have nothing to do. */
  constructor(seed = 0, private readonly manner: Manner = 'carried') { this.head = new HeadMotion(seed) }

  update(posture: Posture, dt: number): FigurePose {
    const { stride, grounded, kick, climb = null, seat = null } = posture
    const kicking = kick ? kickedBody(kick, posture.feet, posture.yaw) : NOT_KICKING
    this.clock += dt
    this.gait.update(posture, dt)
    const seen = this.pitch === null ? posture.pitch : lerp(this.pitch, posture.pitch, ease(FOLLOW_RATE, dt))
    this.pitch = seen
    this.cramped = lerp(this.cramped, clamp01((ROOM.needed - posture.free) / (ROOM.needed - ROOM.least)), ease(CRAMPED_RATE, dt))
    this.air = lerp(this.air, grounded || climb ? 0 : 1, ease(AIR_RATE, dt))
    this.aiming = pulled(this.aiming, posture.drawn, AIM_RATE, dt)
    this.motion = lerp3(this.motion, posture.motion, ease(SWINGING, dt))
    this.swinging = swungOn(this.swinging, levelLength(posture.motion), grounded, dt)
    const ahead = aheadOf(this.gait.yaw)
    const forward = this.motion.x * ahead.x + this.motion.z * ahead.z
    const sway = swayOf(stride, this.swinging)
    // Nobody balances on their feet on the move, least of all where a jump ends: the pace counts, not how much they swing.
    const walking = sizeAt(levelLength(this.motion))
    const carrying = SIDES.map((side) => this.gait.carries(side, posture.feet, posture.yaw, walking))
    // A trunk carries whoever leans on it.
    const support = climb ? [...carrying, sub(climb.to, posture.feet)] : carrying
    // Whoever aims a throw or bends down for something does so with the whole chest. Only the shoulders go along: free hands stay in front of the eyes.
    const would = this.gait.chestAside(posture.yaw) * (1 - clamp01(this.aiming.at)) * (1 - bentDown(posture.level.y - posture.feet.y, posture.crouch ?? 0))
    this.twist = twistedOn(this.twist, turnBetween(this.gait.yaw, posture.yaw + would), dt)
    const aside = turnBetween(posture.yaw, this.gait.yaw + this.twist.by)
    const looks = this.around.update(seat ? this.gait.yaw : null, posture.yaw, posture.yaw + aside, dt)
    const along = looks ? turnBetween(posture.yaw, looks.chest) : aside
    const trunkPosture: TrunkPosture = {
      // The body that goes along with a kick is not bent for that: as if the ground went along as well.
      ...posture, feet: add(posture.feet, kicking.along), hips: this.gait.yaw, along, forward, sway, kicking, turned: this.turned, support, bend: climb ? leanDuring(climb).bend : this.bentOverBank(posture, posture.yaw + along, sway.size, dt), crouch: posture.crouch ?? 0, seat,
    }
    const upright = spineOf(trunkPosture)
    const spine = bentOn(this.spine, seat ? seatedSpine(upright, seat) : upright, dt)
    const trunk = trunkAlong(spine, trunkPosture)
    this.turned = turnToward(this.turned, spine, posture.yaw + along, this.gait.yaw, dt)
    this.spine = spine
    const standing = SIDES.map((side) => [side, this.gait.foot(side)] as const)
    const pelvis = this.pelvis = this.sinking(trunk.pelvis, seat ? null : standing, dt)
    const feet = standing.map(([side, foot]) => [side, this.rolled(side, pelvis, foot, dt)] as const)
    const chest = this.turnedChest(trunk.chest, posture, dt)
    const alone = !SIDES.every((side) => this.hands[side].isBusy)
    const legs = new Map(feet.flatMap(([side, foot]) => this.leg(side, pelvis, foot, posture, dt)))
    // Free arms hang in front of the eyes, and only with a chest that lags behind them.
    const front = looks?.chest ?? posture.yaw + turnBetween(would, aside)
    const doing = seat ? this.resting(posture, seat, legs, front) : posture
    return new Map<Bone, BonePose>([
      ['pelvis', pelvis], ['chest', chest], ...this.head.update(looks ? { ...posture, yaw: looks.head } : posture, chest, dt), ...legs,
      ...SIDES.flatMap((side) => this.arm(side, chest, doing, front, this.moved(side, movingArm(side, seen, {
        manner: this.manner, low: lowness(socketOf(chest, side).y - posture.feet.y),
        leg: signOf(side) * sway.ahead * Math.sign(forward), speed: Math.abs(forward), walking: sway.size, running: sway.running, air: this.air, cramped: this.cramped,
        kick: signOf(side) * kicking.sign * kicking.leg, aiming: side === 'left' ? this.aiming.at : 0,
      }), dt), alone, dt)),
    ])
  }

  /** The least that the back of somebody who crouches bends, or null. `chest`: where they bend to. */
  private bentOverBank({ feet, level, crouch = 0, seat, grounded, footing }: Posture, chest: number, walking: number, dt: number): number | null {
    if (crouch === 0 || seat) { this.least = null; return null }
    const [{ x, z }, { pelvis }] = [belowHips(feet, chest), this]
    const legs = pelvis ? SIDES.flatMap((side) => aboveFolded(side, pelvis, this.onItsToes(side)) ?? []) : []
    const least = Math.max(aboveBank(grounded ? footing(x, z) ?? feet.y : feet.y, walking), ...legs) - feet.y
    this.least = bankFelt(this.least ?? least, least, dt)
    return bentAbove(level.y - NECK.below - feet.y, this.least)
  }
  /** A foot that has rolled as far as in the last picture. */
  private onItsToes(side: Side): FootPose {
    const foot = this.gait.foot(side)
    return tilted(foot, foot.tilt + this.rolls[side])
  }

  /** Hands of a sitter that hold nothing lie on the thighs. */
  private resting(posture: Posture, seat: Seated, legs: ReadonlyMap<Bone, BonePose>, chest: number): Posture {
    const [left, right] = SIDES.map((side) => (posture.grips[side] ? null : onLap(side, legs.get(`${side}:thigh`)!, seat.share, chest)))
    const { grips, things } = posture
    return { ...posture, grips: { left: left?.grip ?? grips.left, right: right?.grip ?? grips.right }, things: { left: left?.thing ?? things.left, right: right?.thing ?? things.right } }
  }

  /** `feet` hold the hips down, or up. Those of somebody who sits do not: null. */
  private sinking(pelvis: BonePose, feet: Parameters<typeof lowered>[1] | null, dt: number): BonePose {
    const { x, y, z } = pelvis.position
    const wanted = feet ? y - lowered(pelvis, feet).position.y : 0
    this.sunk += clamp(wanted - this.sunk, -SINK_RATE * dt, SINK_RATE * dt)
    return { ...pelvis, position: vec3(x, y - this.sunk, z) }
  }

  /** A foot that rolls because the leg does not reach it, and back again. */
  private rolled(side: Side, pelvis: BonePose, foot: FootPose, dt: number): FootPose {
    const roll = this.rolls[side] + clamp(rollToReach(side, pelvis, foot, this.gait.yaw, this.legs[side] ?? null) - this.rolls[side], -ROLL_RATE * dt, ROLL_RATE * dt)
    this.rolls = { ...this.rolls, [side]: roll }
    return tilted(foot, foot.tilt + roll)
  }

  private leg(side: Side, pelvis: BonePose, foot: FootPose, { kick, yaw, footing }: Posture, dt: number): Leg['bones'] {
    const leg = legPose(side, pelvis, foot, this.gait.yaw, side === kick?.side ? kick : null, yaw, { leg: this.legs[side] ?? null, dt }, footing)
    this.legs = { ...this.legs, [side]: leg }
    return leg.bones
  }

  private moved(side: Side, wish: ArmAngles, dt: number): ArmAngles {
    const angles = movedToward(this.arms[side] ?? wish, wish, dt)
    this.arms = { ...this.arms, [side]: angles }
    return angles
  }

  /** A single hand that reaches for something takes its shoulder along. */
  private turnedChest(chest: BonePose, { grips, reaching }: Posture, dt: number): BonePose {
    const both = reaching.left && reaching.right
    const next = (side: Side): Along => {
      const [{ target, weight }, grip, way] = [this.along[side], grips[side], both ? null : reaching[side]]
      const [body, most] = [way?.body ?? 0, TURN_RATE * dt]
      // Whoever lays one thing down and reaches for the next is still down there: the shoulder lets go of the first place before it turns to the other.
      const isSame = body > weight - most
      return { target: grip && way && isSame ? grip.position : target, weight: weight + clamp(body - weight, -most, most) }
    }
    this.along = { left: next('left'), right: next('right') }
    return SIDES.reduce((turned, side) => (this.along[side].weight > 0 ? reachWith(turned, side, this.along[side].target, this.along[side].weight) : turned), chest)
  }

  /** `yaw`: where the chest looks. */
  private arm(side: Side, chest: BonePose, posture: Posture, yaw: number, angles: ArmAngles, alone: boolean, dt: number): readonly (readonly [Bone, BonePose])[] {
    const { yaw: view, pitch, level, grips, things, reaching, touched } = posture
    const socket = socketOf(chest, side, BREATH.shoulders * this.wave(BREATH.rate))
    const alive = { ...angles, raise: angles.raise + BREATH.arms * this.wave(BREATH.rate, -0.08), spread: angles.spread + BREATH.sway * this.wave(BREATH.swayRate, signOf(side) * 0.2) }
    const swung = armFrom(side, socket, yaw, alive)
    const grip = grips[side]
    const free = { ...swung, hand: this.idle[side].update(swung.hand, socket, grip ? null : touched, dt) }
    const { hand: wanted, weight, loose } = this.hands[side].update({
      side, alone, thing: things[side], reach: reaching[side]?.hand ?? 1,
      free: { ...free.hand, elbow: normalize(sub(free.elbow, lerp3(socket, free.hand.position, 0.5))) },
      grip: grip && { ...grip, elbow: normalize(grip.elbow ?? elbowOf(side, HANGING_ELBOW, yaw)) },
      eyes: eyesAt(level, view, pitch), camera: quatMultiply(quatFromYaw(view), quatFromAxis(vec3(1, 0, 0), pitch)),
    }, dt)
    const hand = withinReach(wanted, socket, ARM + SHOULDER_GIVES)
    const way = sub(hand.position, socket)
    const shoulder = add(socket, scale(normalize(way), Math.max(0, length(way) - ARM)))
    const hanging = elbowBehindBack(side, chest.rotation, way, hand.elbow ?? free.elbow)
    const wished = weight > 0 ? lerp3(normalize(hanging), normalize(easedPole({ side, shoulder, pole: hanging }, hand)), weight) : hanging
    const pole = this.elbow(side, sub(hand.position, shoulder), wished, yaw, dt)
    const { joint } = bend(shoulder, hand.position, UPPER_ARM, FOREARM, pole)
    const straight = straightHand({ side, shoulder, pole }, hand.position)
    const rotation = handFrom(side, straight, this.wrist(side, possible(wristOf(side, straight, hand.rotation), loose), loose, dt))
    const [upper, lower] = [sub(joint, shoulder), sub(hand.position, joint)]
    // An elbow is a hinge: the inside of both halves of the arm looks to where it bends. What turns is the shoulder.
    const hinge = cross(way, pole)
    return [
      [`${side}:upperArm`, boneAlong(shoulder, upper, cross(upper, hinge))],
      [`${side}:foreArm`, boneAlong(joint, lower, cross(lower, hinge))],
      [`${side}:hand`, { position: hand.position, rotation }],
      ...fingersOf(side, { ...hand, rotation }),
    ]
  }

  /** Where the elbow of an arm along this way points, on the way to where it should. */
  private elbow(side: Side, way: Vec3, wished: Vec3, yaw: number, dt: number): Vec3 {
    const [before, turned] = [this.elbows[side], quatFromYaw(yaw)]
    const { points, speed } = before ? hingeOn(normalize(way), { ...before, points: rotate(turned, before.points) }, wished, ELBOW, dt) : { points: wished, speed: 0 }
    this.elbows = { ...this.elbows, [side]: { points: rotate(quatInverse(turned), points), speed } }
    return points
  }

  private wrist(side: Side, wished: Wrist, loose: number, dt: number): Wrist {
    const wrist = wristOn(this.wrists[side] ?? wished, wished, loose, dt)
    this.wrists = { ...this.wrists, [side]: wrist }
    return wrist
  }

  /** -1..1 */
  private wave(rate: number, phase = 0): number { return Math.sin((this.clock * rate + phase) * 2 * Math.PI) }
}
