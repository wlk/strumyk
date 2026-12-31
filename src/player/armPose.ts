import { add, clamp, clamp01, cross, lerp, scale, smoothstep, vec3, type Vec3 } from '../core/math'
import { handTurn, LOOSE_FIST, mixBends, RELAXED, type HandPose } from './handPose'
import { aheadOf, rightOf } from './head'
import { FOREARM, signOf, square, UPPER_ARM, type Side } from './skeleton'

/** Angles of an arm that holds nothing, radians. */
export interface ArmAngles {
  /** The upper arm: forward from hanging down, and away from the body. */
  readonly raise: number
  readonly spread: number
  /** The elbow, 0 is straight. */
  readonly bend: number
  /** How far the forearm points across the body. */
  readonly inward: number
  /** The palm faces the body at 0, and turns down from there. */
  readonly turn: number
  /** The hand bends back at the wrist. */
  readonly wrist: number
  /** The fingers: 0 relaxed, 1 a loose fist. No angle, but it changes together with them. */
  readonly closed: number
}
/** The same for every joint of two arms. */
const joined = (a: ArmAngles, b: ArmAngles, how: (a: number, b: number) => number): ArmAngles => ({
  raise: how(a.raise, b.raise), spread: how(a.spread, b.spread), bend: how(a.bend, b.bend), inward: how(a.inward, b.inward), turn: how(a.turn, b.turn), wrist: how(a.wrist, b.wrist), closed: how(a.closed, b.closed),
})
const STILL: ArmAngles = { raise: 0, spread: 0, bend: 0, inward: 0, turn: 0, wrist: 0, closed: 0 }
const mixAngles = (a: ArmAngles, b: ArmAngles, t: number): ArmAngles => joined(a, b, (from, to) => lerp(from, to, t))
const addAngles = (a: ArmAngles, b: ArmAngles): ArmAngles => joined(a, b, (one, other) => one + other)
/** No joint turns faster than this, radians per second: not even when a runner is stopped by a trunk. */
const FASTEST = 9
export const movedToward = (now: ArmAngles, wish: ArmAngles, dt: number): ArmAngles =>
  joined(now, wish, (from, to) => from + clamp(to - from, -FASTEST * dt, FASTEST * dt))

export interface FreeArm { readonly elbow: Vec3; readonly hand: HandPose }

/** From the angles of the joints to the places of elbow and hand. */
export const armFrom = (side: Side, socket: Vec3, yaw: number, { raise, spread, bend, inward, turn, wrist, closed }: ArmAngles): FreeArm => {
  const sign = signOf(side)
  const [out, ahead, up] = [scale(rightOf(yaw), sign), aheadOf(yaw), vec3(0, 1, 0)]
  const swung = add(scale(up, -Math.cos(raise)), scale(ahead, Math.sin(raise)))
  const upper = add(scale(swung, Math.cos(spread)), scale(out, Math.sin(spread)))
  const front = add(scale(up, Math.sin(raise)), scale(ahead, Math.cos(raise)))
  const outside = add(scale(out, Math.cos(spread)), scale(swung, -Math.sin(spread)))
  const lower = add(scale(upper, Math.cos(bend)), scale(add(scale(front, Math.cos(inward)), scale(outside, -Math.sin(inward))), Math.sin(bend)))
  const elbow = add(socket, scale(upper, UPPER_ARM))
  const inside = square(scale(out, -1), lower)
  const under = scale(cross(inside, lower), sign)
  const palm = add(scale(inside, Math.cos(turn)), scale(under, Math.sin(turn)))
  const pointing = add(scale(lower, Math.cos(wrist)), scale(palm, -Math.sin(wrist)))
  const facing = add(scale(palm, Math.cos(wrist)), scale(lower, Math.sin(wrist)))
  return { elbow, hand: { position: add(elbow, scale(lower, FOREARM)), rotation: handTurn(side, pointing, facing), fingers: mixBends(RELAXED, LOOSE_FIST, clamp01(closed)) } }
}

/** The arm that does not throw points to where the thing is to fly: up and down with the view, by its pitch, radians. */
const AIMING: readonly (ArmAngles & { readonly pitch: number })[] = [
  { ...STILL, pitch: 0.45, raise: 1.92, spread: 0.12, bend: 0.55, inward: 0.2, turn: 1.1 },
  { ...STILL, pitch: 0.2, raise: 1.68, spread: 0.12, bend: 0.55, inward: 0.2, turn: 1.1 },
  { ...STILL, pitch: 0, raise: 1.475, spread: 0.12, bend: 0.57, inward: 0.2, turn: 1.1 },
  { ...STILL, pitch: -0.4, raise: 1.07, spread: 0.12, bend: 0.51, inward: 0.2, turn: 1.1 },
  { ...STILL, pitch: -0.8, raise: 0.7, spread: 0.12, bend: 0.37, inward: 0.18, turn: 1.1 },
  { ...STILL, pitch: -1.05, raise: 0.66, spread: 0.12, bend: 0.15, inward: 0.08, turn: 1 },
]
const aimingArm = (pitch: number): ArmAngles => {
  const next = AIMING.findIndex((row) => row.pitch <= pitch)
  if (next === 0) return AIMING[0]!
  if (next < 0) return AIMING.at(-1)!
  const [above, below] = [AIMING[next - 1]!, AIMING[next]!]
  return mixAngles(below, above, (pitch - below.pitch) / (above.pitch - below.pitch))
}

/** Nobody holds both arms alike: the left one is a little lower and turned further. */
const UNEVEN: Readonly<Record<Side, ArmAngles>> = { left: { ...STILL, raise: -0.025, bend: -0.02, turn: 0.12, wrist: -0.05 }, right: STILL }

/**
 * For others the arms of a walker are `hanging` beside the body. A player who looks ahead would never see arms like that, not even
 * those of a runner: their own are `carried` with the elbows bent. Nobody walks with their hands held up in the picture, though:
 * they stay below it while the player stands, and only come up to its lower edge where the arms swing ahead.
 */
export type Manner = 'carried' | 'hanging'
interface Carriage {
  readonly rest: ArmAngles
  /** What walking and running do to it: with the elbows bent and the hands half closed a runner can swing the arms quickly. */
  readonly walking: ArmAngles
  readonly running: ArmAngles
  /** In the air the arms go up and out, to keep the balance: those of a runner as well. */
  readonly airborne: ArmAngles
  /** In front of a trunk the elbows go back, or the hands would go into the bark. */
  readonly cramped: ArmAngles
  /** How far the arm swings to each side, radians for every m/s. In front the elbow adds a part of that, and the hand comes `across` the body. */
  readonly swing: { readonly walking: number; readonly running: number; readonly elbow: number; readonly across: number }
}
const CARRIAGES: Readonly<Record<Manner, Carriage>> = {
  carried: {
    rest: { raise: 0.16, spread: 0.2, bend: 0.8, inward: 0.1, turn: 0.3, wrist: 0, closed: 0 },
    walking: { ...STILL, raise: 0.24, bend: 0.3 },
    running: { ...STILL, raise: -0.04, bend: 0.34, inward: 0.06, turn: 0.1, closed: 1 },
    airborne: { ...STILL, raise: 0.92, spread: 0.24, bend: 0.1, turn: 0.35 },
    cramped: { ...STILL, raise: -0.5, bend: 0.4 },
    swing: { walking: 0.15, running: 0.135, elbow: 0.6, across: 0.3 },
  },
  hanging: {
    rest: { raise: -0.03, spread: 0.17, bend: 0.36, inward: 0.12, turn: 0.2, wrist: 0, closed: 0 },
    walking: STILL,
    running: { ...STILL, raise: -0.12, spread: 0.09, bend: 1.15, inward: 0.27, turn: 0.15, closed: 1 },
    airborne: { ...STILL, raise: 0.16, spread: 0.34, bend: -0.2, inward: -0.08 },
    cramped: STILL,
    swing: { walking: 0.16, running: 0.125, elbow: 0.5, across: 0.6 },
  },
}
/** Who looks at their boots on the way lets the arms hang lower, and they swing less, or they would pass in front of the ground all the time. By the pitch, radians. */
const LOOKING_DOWN = { from: -0.35, to: -1.15, less: 0.75 } as const
/**
 * Low above the ground there is no room for hanging arms: they reach ahead between the knees, which point outward. The hands stay a little apart, or
 * they would go into each other, and below the middle of the picture of whoever looks for something on the ground.
 */
const FOLDED: ArmAngles = { raise: 0.8, spread: 0.15, bend: 0.55, inward: 0.45, turn: 0.5, wrist: -0.22, closed: 0 }
/** Below this height of the shoulder above the feet the arms begin to fold, and here they are folded: metres. The thighs, which come up on the way down, must not meet them. */
const LOW = { from: 1.25, to: 0.95 } as const
/** 0..1: how little room there is for hanging arms. */
export const lowness = (shoulder: number): number => smoothstep(LOW.from, LOW.to, shoulder)
/** An arm that points somewhere hardly swings with the steps: this share of it is left. */
const STEADY = 0.35
/** A leg that kicks takes the opposite arm along. */
const KICKED = 0.45
/** No elbow bends backwards, and an arm that does something is never quite straight, radians. */
const NEARLY_STRAIGHT = 0.15

interface ArmPosture {
  readonly manner: Manner
  /** 0..1: how close to the ground the shoulder is. */
  readonly low: number
  /** The leg of the same side is ahead of the body (1) or behind it (-1). */
  readonly leg: number
  readonly speed: number
  /** 0..1: how much of a walk it is, and how much of a run. */
  readonly walking: number
  readonly running: number
  /** 0..1: in the air, and without room ahead. */
  readonly air: number
  readonly cramped: number
  /** The leg of the same side is far ahead in a kick (1), or drawn back (-1), and that of the other side the other way round. */
  readonly kick: number
  /** 0..1: the other arm is drawn back for a throw. */
  readonly aiming: number
}
const times = (angles: ArmAngles, t: number): ArmAngles => mixAngles(STILL, angles, t)

/** The arm of somebody on the move: it swings against the leg of its side, which keeps the body from turning. */
export const movingArm = (side: Side, pitch: number, { manner, low, leg, speed, walking, running, air, cramped, kick, aiming }: ArmPosture): ArmAngles => {
  const { rest, walking: walker, running: runner, airborne, cramped: stopped, swing } = CARRIAGES[manner]
  const share = manner === 'carried' ? 1 - LOOKING_DOWN.less * smoothstep(LOOKING_DOWN.from, LOOKING_DOWN.to, pitch) : 1
  const raise = -(leg * speed * share * lerp(1, STEADY, aiming) * lerp(swing.walking, swing.running, running) + kick * KICKED)
  // An arm that points somewhere does so at every pace and in the air: nothing of this is added to it.
  const free = [
    times(walker, walking * (1 - low) * share), times(runner, running * (1 - air) * share), times({ ...airborne, raise: airborne.raise * share }, air),
  ].reduce(addAngles, mixAngles(rest, FOLDED, low))
  const arm = [
    UNEVEN[side], times(stopped, cramped), { ...STILL, raise, bend: raise * swing.elbow, inward: raise * swing.across },
  ].reduce(addAngles, mixAngles(free, aimingArm(pitch), aiming))
  return { ...arm, bend: Math.max(NEARLY_STRAIGHT, arm.bend) }
}
