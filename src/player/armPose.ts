import { add, clamp, clamp01, cross, lerp, scale, vec3, type Vec3 } from '../core/math'
import { handTurn, RELAXED, type HandPose } from './handPose'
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
}
/** The same for every joint of two arms. */
const joined = (a: ArmAngles, b: ArmAngles, how: (a: number, b: number) => number): ArmAngles => ({
  raise: how(a.raise, b.raise), spread: how(a.spread, b.spread), bend: how(a.bend, b.bend), inward: how(a.inward, b.inward), turn: how(a.turn, b.turn), wrist: how(a.wrist, b.wrist),
})
const STILL: ArmAngles = { raise: 0, spread: 0, bend: 0, inward: 0, turn: 0, wrist: 0 }
const mixAngles = (a: ArmAngles, b: ArmAngles, t: number): ArmAngles => joined(a, b, (from, to) => lerp(from, to, t))
const addAngles = (a: ArmAngles, b: ArmAngles): ArmAngles => joined(a, b, (one, other) => one + other)
/** No joint turns faster than this, radians per second: not even when a runner is stopped by a trunk. */
const FASTEST = 9
export const movedToward = (now: ArmAngles, wish: ArmAngles, dt: number): ArmAngles =>
  joined(now, wish, (from, to) => from + clamp(to - from, -FASTEST * dt, FASTEST * dt))

export interface FreeArm { readonly elbow: Vec3; readonly hand: HandPose }

/** From the angles of the joints to the places of elbow and hand. */
export const armFrom = (side: Side, socket: Vec3, yaw: number, { raise, spread, bend, inward, turn, wrist }: ArmAngles): FreeArm => {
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
  return { elbow, hand: { position: add(elbow, scale(lower, FOREARM)), rotation: handTurn(side, pointing, facing), fingers: RELAXED } }
}

/**
 * Arms ready to push twigs aside: bent at the elbow, with the hands at the lower edge of the picture. Who looks up lifts
 * them, who looks at their feet lets them hang. By the pitch of the view, radians.
 */
const READY: readonly (ArmAngles & { readonly pitch: number })[] = [
  { pitch: 0.45, raise: 1.42, spread: 0.2, bend: 1.5, inward: 0.3, turn: 0.55, wrist: 0 },
  { pitch: 0.2, raise: 1.18, spread: 0.2, bend: 1.5, inward: 0.3, turn: 0.55, wrist: 0 },
  { pitch: 0, raise: 0.975, spread: 0.2, bend: 1.52, inward: 0.3, turn: 0.55, wrist: 0 },
  { pitch: -0.4, raise: 0.57, spread: 0.2, bend: 1.46, inward: 0.3, turn: 0.55, wrist: 0 },
  { pitch: -0.8, raise: 0.2, spread: 0.2, bend: 1.32, inward: 0.28, turn: 0.55, wrist: 0 },
  { pitch: -1.05, raise: 0.16, spread: 0.2, bend: 0.95, inward: 0.18, turn: 0.45, wrist: 0 },
  { pitch: -1.3, raise: 0.18, spread: 0.2, bend: 0.55, inward: 0.06, turn: 0.35, wrist: 0 },
]
const readyArm = (pitch: number): ArmAngles => {
  const next = READY.findIndex((row) => row.pitch <= pitch)
  if (next === 0) return READY[0]!
  if (next < 0) return READY.at(-1)!
  const [above, below] = [READY[next - 1]!, READY[next]!]
  return mixAngles(below, above, (pitch - below.pitch) / (above.pitch - below.pitch))
}

/** Nobody holds both arms alike: the left one is a little lower and turned further. */
const UNEVEN: Readonly<Record<Side, ArmAngles>> = { left: { ...STILL, raise: -0.025, bend: -0.02, turn: 0.12, wrist: -0.05 }, right: STILL }
/** In the air the arms go up and out, to keep the balance: those of a runner as well. */
const AIRBORNE: ArmAngles = { ...STILL, raise: 0.16, spread: 0.34, bend: -0.2, inward: -0.08 }
/** The arm that does not throw points to where the thing is to fly: from where it is ready. */
const AIMING: ArmAngles = { ...STILL, raise: 0.5, spread: -0.08, bend: -0.95, inward: -0.1, turn: 0.55 }

/**
 * Players see their own arms `ready` in the picture. Nobody walks through a forest like that: for others the arms of a walker are
 * `hanging` beside the body.
 */
export type Manner = 'ready' | 'hanging'
interface Carriage {
  /** By the pitch of the view, and by how little room there is below the shoulder, 0..1. */
  readonly rest: (pitch: number, low: number) => ArmAngles
  /** What a runner does to it: with the elbows bent the arms can swing quickly. */
  readonly running: ArmAngles
  /** In front of a trunk the elbows go back and the hands come to the chest. */
  readonly cramped: ArmAngles
  /** How far the arm swings to each side, radians for every m/s. In front the elbow adds a part of that, and the hand comes `across` the body. */
  readonly swing: { readonly walking: number; readonly running: number; readonly elbow: number; readonly across: number }
}
const HANGING: ArmAngles = { raise: -0.03, spread: 0.17, bend: 0.36, inward: 0.12, turn: 0.2, wrist: 0 }
/** Low above the ground there is no room for hanging arms: they lie on the thighs. */
const FOLDED: ArmAngles = { raise: 0.42, spread: 0.22, bend: 1.45, inward: 0.45, turn: 0.7, wrist: 0 }
const CARRIAGES: Readonly<Record<Manner, Carriage>> = {
  ready: {
    rest: readyArm,
    running: { ...STILL, raise: -0.38, bend: 0.12, inward: 0.12 },
    cramped: { ...STILL, raise: -0.62, bend: 0.62 },
    swing: { walking: 0.085, running: 0.13, elbow: 0.55, across: 0 },
  },
  hanging: {
    rest: (_, low) => mixAngles(HANGING, FOLDED, low),
    running: { ...STILL, raise: -0.12, spread: 0.09, bend: 1.15, inward: 0.27, turn: 0.15 },
    cramped: STILL,
    swing: { walking: 0.16, running: 0.125, elbow: 0.5, across: 0.6 },
  },
}
/** Below this height of the shoulder above the feet the arms begin to fold, and here they are folded: metres. */
const LOW = { from: 1.02, to: 0.72 } as const
/** 0..1: how little room there is for hanging arms. */
export const lowness = (shoulder: number): number => clamp01((LOW.from - shoulder) / (LOW.from - LOW.to))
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
export const movingArm = (side: Side, pitch: number, { manner, low, leg, speed, running, air, cramped, kick, aiming }: ArmPosture): ArmAngles => {
  const { rest, running: runner, cramped: stopped, swing } = CARRIAGES[manner]
  const raise = -(leg * speed * lerp(swing.walking, swing.running, running) + kick * KICKED)
  const arm = [
    UNEVEN[side], times(runner, running * (1 - air)), times(AIRBORNE, air), times(stopped, cramped), { ...STILL, raise, bend: raise * swing.elbow, inward: raise * swing.across },
  ].reduce(addAngles, mixAngles(rest(pitch, low), addAngles(readyArm(pitch), AIMING), aiming))
  return { ...arm, bend: Math.max(NEARLY_STRAIGHT, arm.bend) }
}
