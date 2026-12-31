import { add, clamp, cross, dot, lerp, normalize, quatFromAxis, quatInverse, quatMultiply, rotate, scale, sub, vec3, type Quat, type Vec3 } from '../core/math'
import { handTurn } from './handPose'
import { bend, FOREARM, signOf, square, UPPER_ARM, type BonePose, type Side } from './skeleton'

/** How a hand is turned against the arm that it belongs to, radians. All 0: in line with it, the thumb on the side of the upper arm. */
export interface Wrist {
  /** The forearm turns the palm up, or down if this is negative. */
  readonly turn: number
  /** Toward the palm, or back. */
  readonly flex: number
  /** Toward the little finger, or toward the thumb. */
  readonly aside: number
}
/** Each way as far as it goes, radians. */
interface Limits { readonly turn: number; readonly flex: number; readonly back: number; readonly little: number; readonly thumb: number }
/**
 * What is still comfortable, radians. People get about 80° toward the palm, 70° back, 35° toward the little finger and 20°
 * toward the thumb, and turn the forearm by 80° each way, but nobody carries anything like that.
 */
const MOST: Limits = { turn: 1.2, flex: 0.9, back: 1, little: 0.55, thumb: 0.3 }
/** What people can do at all, radians. */
const UTMOST: Limits = { turn: 1.75, flex: 1.25, back: 1.3, little: 0.75, thumb: 0.5 }

/**
 * A hand turns on its arm no faster than this, radians per second: one that holds something, as in a throw, and one that has let go. If it should
 * turn by more than half a circle it has all at once gone too far the other way: then it goes back all the way that an arm can turn, and does not
 * flip from one end of it to the other.
 */
const TURNS_BY = { holding: 30, loose: 14 } as const

export interface Arm {
  readonly side: Side
  readonly shoulder: Vec3
  /** Where the elbow points. */
  readonly pole: Vec3
}

/** The hand at the end of this arm, if the wrist does nothing. */
export const straightHand = ({ side, shoulder, pole }: Arm, wrist: Vec3): Quat => {
  const { joint, end } = bend(shoulder, wrist, UPPER_ARM, FOREARM, pole)
  const way = normalize(sub(wrist, shoulder))
  const out = square(pole, way)
  const fingers = normalize(sub(end, joint))
  // At right angles to the forearm, on the side of the shoulder. Also for a straight arm, which has no such side.
  const thumb = normalize(add(scale(way, -dot(sub(joint, shoulder), out)), scale(out, -dot(sub(end, joint), way))))
  return handTurn(side, fingers, scale(cross(thumb, fingers), signOf(side)))
}

/** The forearm turns first, then the wrist bends. */
export const handFrom = (side: Side, straight: Quat, { turn, flex, aside }: Wrist): Quat => {
  const sign = signOf(side)
  const turned = quatMultiply(straight, quatFromAxis(vec3(0, -sign, 0), turn))
  const bent = Math.hypot(flex, aside)
  return bent < 1e-6 ? turned : quatMultiply(turned, quatFromAxis(vec3(-aside / bent, 0, (-sign * flex) / bent), bent))
}

/** The other way round: what the wrist does so that the hand is turned like this. */
export const wristOf = (side: Side, straight: Quat, hand: Quat): Wrist => {
  const sign = signOf(side)
  const seen = quatMultiply(quatInverse(straight), hand)
  const [y, w] = seen.w < 0 ? [-seen.y, -seen.w] : [seen.y, seen.w]
  const angle = 2 * Math.atan2(y, w)
  const bent = quatMultiply(quatFromAxis(vec3(0, 1, 0), -angle), seen)
  const back = bent.w < 0 ? -1 : 1
  const sin = Math.hypot(bent.x, bent.z)
  const share = sin < 1e-6 ? 2 * back : (back * 2 * Math.atan2(sin, Math.abs(bent.w))) / sin
  return { turn: -sign * angle, flex: -sign * bent.z * share, aside: -bent.x * share }
}

const within = ({ turn, flex, aside }: Wrist, limits: Limits, more = 1): Wrist => {
  const far = Math.hypot(flex / (flex > 0 ? limits.flex : limits.back), aside / (aside > 0 ? limits.little : limits.thumb)) / more
  const share = far > 1 ? 1 / far : 1
  return { turn: clamp(turn, -limits.turn * more, limits.turn * more), flex: flex * share, aside: aside * share }
}
/** The closest to it that a person does without effort. `more`: with this much more or less effort. */
export const comfortable = (wrist: Wrist, more = 1): Wrist => within(wrist, MOST, more)
/** The closest to it that a person can do at all: rather than break a wrist, a hand lies askew on what it holds. `loose`, 0..1: it holds nothing, and does what is comfortable. */
export const possible = (wrist: Wrist, loose: number): Wrist => {
  const [tight, free] = [within(wrist, UTMOST), comfortable(wrist)]
  return { turn: lerp(tight.turn, free.turn, loose), flex: lerp(tight.flex, free.flex, loose), aside: lerp(tight.aside, free.aside, loose) }
}

/** The wrist a moment later, on the way to where it should be. `loose`: see above. */
export const wristOn = (before: Wrist, wished: Wrist, loose: number, dt: number): Wrist => {
  const far = Math.hypot(wished.turn - before.turn, wished.flex - before.flex, wished.aside - before.aside)
  const share = Math.min(1, (lerp(TURNS_BY.holding, TURNS_BY.loose, loose) * dt) / Math.max(1e-9, far))
  return { turn: lerp(before.turn, wished.turn, share), flex: lerp(before.flex, wished.flex, share), aside: lerp(before.aside, wished.aside, share) }
}

/**
 * The elbow of a hand that holds something is free to swing around the line from the shoulder to the wrist. People move it until
 * the wrist is comfortable: at most this far out and in from where it would hang, radians. `stays` is what keeps it from moving
 * for nothing, compared with a wrist at its limit.
 */
const SWIVEL = { out: 0.9, in: 0.5, stays: 0.5, tries: 13 } as const
const strainOf = ({ turn, flex, aside }: Wrist): number =>
  (flex / (flex > 0 ? MOST.flex : MOST.back)) ** 2 + (aside / (aside > 0 ? MOST.little : MOST.thumb)) ** 2 + Math.max(0, Math.abs(turn) - MOST.turn) ** 2 * 4

/** Where the elbow goes for a hand that has to be turned like this. */
export const easedPole = (arm: Arm, { position, rotation }: BonePose): Vec3 => {
  const { side, shoulder, pole } = arm
  const axis = normalize(sub(position, shoulder))
  const from = square(pole, axis)
  // Around an axis that points away from the shoulder the right elbow swings out against the clock.
  const swung = (angle: number): Vec3 => rotate(quatFromAxis(axis, angle * signOf(side)), from)
  const costOf = (angle: number): number =>
    strainOf(wristOf(side, straightHand({ ...arm, pole: swung(angle) }, position), rotation)) + (angle * angle * SWIVEL.stays) / (SWIVEL.out * SWIVEL.out)
  const step = (SWIVEL.out + SWIVEL.in) / (SWIVEL.tries - 1)
  const costs = Array.from({ length: SWIVEL.tries }, (_, i) => costOf(i * step - SWIVEL.in))
  const best = costs.indexOf(Math.min(...costs))
  const [before, after] = [costs[best - 1], costs[best + 1]]
  // The lowest point of a parabola through the three best ones: the elbow does not jump from one try to the next.
  const bent = before !== undefined && after !== undefined ? before + after - 2 * costs[best]! : 0
  return swung((best + (bent > 1e-9 ? clamp((before! - after!) / (2 * bent), -0.5, 0.5) : 0)) * step - SWIVEL.in)
}

/** How close this comes to what a wrist can do, with the elbow where it is best: 1 is the most. */
export const strainOn = (arm: Arm, hand: BonePose): number => {
  const { turn, flex, aside } = wristOf(arm.side, straightHand({ ...arm, pole: easedPole(arm, hand) }, hand.position), hand.rotation)
  return Math.max(Math.abs(turn) / UTMOST.turn, flex / UTMOST.flex, -flex / UTMOST.back, aside / UTMOST.little, -aside / UTMOST.thumb)
}
