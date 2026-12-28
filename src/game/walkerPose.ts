import { length, lerp, lerp3, quatMix, sub, turnBetween, type Quat, type Vec3 } from '../core/math'
import type { Dirt } from '../player/dirt'
import type { Lunge, Stride } from '../player/gait'
import { mixHands, type HandPose } from '../player/handPose'
import type { Swing } from '../player/kickPose'
import type { ClimbPlan } from '../player/ontoTrunk'
import type { Pace } from '../player/player'
import type { Reach } from '../player/reach'
import type { Seated } from '../player/sitting'
import { SIDES, type Side } from '../player/skeleton'

/** A thing that goes where the hands of a player go. */
export interface Held { readonly id: number; readonly position: Vec3; readonly rotation: Quat }

/** A hand that is on something, or on its way there. */
export interface HandDoing {
  /** The loose thing that it is on, or null for what stays where it is, like the trunk of a tree. */
  readonly on: number | null
  /** Another number as soon as the hand does something else, also with the same thing. */
  readonly what: number
  /** The hand, seen from that thing. */
  readonly grip: HandPose
  /** Null as soon as it has got there. */
  readonly reach: Reach | null
}

/** Another player as they are seen at one moment: all that their body follows from, and nothing that everybody can work out alone. */
export interface WalkerPose {
  readonly feet: Vec3
  readonly yaw: number
  readonly pitch: number
  /** The eyes with the head held level, seen from the feet: lower while crouching, ahead of them while bending down. Without what the steps do to them. */
  readonly eyes: Vec3
  /** Metres per second. */
  readonly motion: Vec3
  readonly grounded: boolean
  readonly stride: Stride
  readonly pace: Pace
  /** Down to crouch, the shoulders turned to the left, an arm drawn back for a throw, bent with the back and not with the knees, and what the arms carry, as in `Posture`, and how much soil lies on their shovel. */
  readonly body: BodyDoing
  readonly lunge: Lunge | null
  readonly climb: (ClimbPlan & { readonly time: number }) | null
  readonly kick: Swing | null
  readonly hands: Readonly<Record<Side, HandDoing | null>>
  /** What moves with their hands, and where it is. Wood that they pull does not: that is a thing of the world. */
  readonly held: readonly Held[]
  /** Loose soil in their backpack, cubic metres. */
  readonly soil: number
  /** Mud and water on their boots and trousers. */
  readonly dirt: Dirt
  readonly seat: Seated | null
}
export interface BodyDoing { readonly crouch: number; readonly twist: number; readonly drawn: number; readonly stoop: number; readonly load: number; readonly onBlade: number }

/** Further apart than this, two poses are a jump to another place and not a walk, metres. */
const JUMP = 6
const THERE: Reach = { hand: 1, body: 0 }

const mixReach = (a: Reach | null, b: Reach | null, t: number): Reach | null => {
  if (!a && !b) return null
  const [from, to] = [a ?? THERE, b ?? THERE]
  return { hand: lerp(from.hand, to.hand, t), body: lerp(from.body, to.body, t) }
}
const isSame = (a: Vec3, b: Vec3): boolean => a.x === b.x && a.y === b.y && a.z === b.z

type GoesOn<T> = (a: T, b: T) => boolean
const HAND_GOES_ON: GoesOn<HandDoing> = (a, b) => a.what === b.what && a.on === b.on
const LUNGE_GOES_ON: GoesOn<Lunge> = (a, b) => a.side === b.side
const KICK_GOES_ON: GoesOn<Swing> = (a, b) => a.side === b.side && a.time <= b.time
const CLIMB_GOES_ON: GoesOn<NonNullable<WalkerPose['climb']>> = (a, b) => isSame(a.from, b.from) && isSame(a.to, b.to)
const SEAT_GOES_ON: GoesOn<Seated> = (a, b) => a.yaw === b.yaw && a.hangs === b.hangs

/** Between two moments. Whatever is only there at one of them stays as it was until the later one: that is told as soon as it is so. */
type Mix<T> = (a: T, b: T, t: number) => T
const orBefore = <T>(goesOn: GoesOn<T>, mix: Mix<T>): Mix<T | null> => (a, b, t) => (a && b && goesOn(a, b) ? mix(a, b, t) : t < 1 ? a : b)

const mixHeld: Mix<readonly Held[]> = (a, b, t) => (t < 1 ? a : b).map((held) => {
  const [from, to] = [a, b].map((all) => all.find(({ id }) => id === held.id))
  return from && to ? { id: held.id, position: lerp3(from.position, to.position, t), rotation: quatMix(from.rotation, to.rotation, t) } : held
})
const mixHand = orBefore(HAND_GOES_ON, (a, b, t) => ({ ...b, grip: mixHands(a.grip, b.grip, t), reach: mixReach(a.reach, b.reach, t) }))
const mixLunge = orBefore(LUNGE_GOES_ON, (a, b, t) => ({ side: b.side, by: lerp3(a.by, b.by, t), both: lerp3(a.both, b.both, t) }))
const mixKick = orBefore(KICK_GOES_ON, (a, b, t) => ({ ...b, time: lerp(a.time, b.time, t), at: lerp3(a.at, b.at, t), over: lerp(a.over, b.over, t), share: lerp(a.share, b.share, t) }))
const mixClimb = orBefore(CLIMB_GOES_ON, (a, b, t) => ({ ...b, time: lerp(a.time, b.time, t) }))
const mixSeat = orBefore(SEAT_GOES_ON, (a, b, t) => ({ ...b, share: lerp(a.share, b.share, t) }))
const mixBody: Mix<BodyDoing> = (a, b, t) => ({
  crouch: lerp(a.crouch, b.crouch, t), twist: lerp(a.twist, b.twist, t), drawn: lerp(a.drawn, b.drawn, t), stoop: lerp(a.stoop, b.stoop, t), load: lerp(a.load, b.load, t),
  onBlade: lerp(a.onBlade, b.onBlade, t),
})

export const poseBetween: Mix<WalkerPose> = (a, b, t) => {
  if (Math.hypot(b.feet.x - a.feet.x, b.feet.z - a.feet.z) > JUMP) return b
  const steps = lerp(a.stride.count + a.stride.progress, b.stride.count + b.stride.progress, t)
  const [left, right] = SIDES.map((side) => mixHand(a.hands[side], b.hands[side], t))
  return {
    feet: lerp3(a.feet, b.feet, t), yaw: a.yaw + turnBetween(a.yaw, b.yaw) * t, pitch: lerp(a.pitch, b.pitch, t), eyes: lerp3(a.eyes, b.eyes, t),
    motion: lerp3(a.motion, b.motion, t), grounded: (t < 1 ? a : b).grounded, pace: b.pace,
    stride: { count: Math.floor(steps), progress: steps - Math.floor(steps), length: b.stride.length, backwards: b.stride.backwards },
    body: mixBody(a.body, b.body, t), lunge: mixLunge(a.lunge, b.lunge, t), climb: mixClimb(a.climb, b.climb, t), kick: mixKick(a.kick, b.kick, t),
    hands: { left: left ?? null, right: right ?? null }, held: mixHeld(a.held, b.held, t), soil: b.soil, dirt: b.dirt, seat: mixSeat(a.seat, b.seat, t),
  }
}

const isBreak = <T>(a: T | null, b: T | null, goesOn: GoesOn<T>): boolean => (a && b ? !goesOn(a, b) : a !== b)

/** One moment does not follow smoothly from the other: a hand opened, a foot left the ground. Between them nothing can be guessed. */
export const isSudden = (a: WalkerPose, b: WalkerPose): boolean =>
  a.grounded !== b.grounded || a.held.length !== b.held.length || a.held.some(({ id }, n) => id !== b.held[n]!.id) || SIDES.some((side) => isBreak(a.hands[side], b.hands[side], HAND_GOES_ON)) ||
  isBreak(a.lunge, b.lunge, LUNGE_GOES_ON) || isBreak(a.kick, b.kick, KICK_GOES_ON) || isBreak(a.climb, b.climb, CLIMB_GOES_ON) ||
  isBreak(a.seat, b.seat, SEAT_GOES_ON)

/** What the hands move this far in one step, seen from the feet, is thrown or struck with, metres. */
const QUICK = 0.03
/** Something in the hands goes so fast that every step of it counts, or the arm of a thrower would seem to stop when the hand opens. */
export const isQuick = (a: WalkerPose, b: WalkerPose): boolean => b.held.some(({ id, position }) => {
  const before = a.held.find((held) => held.id === id)
  return before !== undefined && length(sub(sub(position, b.feet), sub(before.position, a.feet))) > QUICK
})
