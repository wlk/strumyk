import { add, clamp, clamp01, cross, dot, length, lerp, lerp3, moveToward, normalize, quatFromAxis, quatFromYaw, quatMultiply, rotate, scale, smoothstep, softMin, sub, vec3, type Vec3 } from '../core/math'
import type { Footing } from './foothold'
import { ankleAt, toePitch } from './footRoll'
import type { FootPose } from './gait'
import { aheadOf, rightOf } from './head'
import { kickedFoot, type Swing } from './kickPose'
import { bend, BODY, boneAlong, SHIN, signOf, square, THIGH, TOES, type Bone, type BonePose, type Side } from './skeleton'

const UP = vec3(0, 1, 0)
/** Narrows down where a cost is least between two numbers, by the golden section: so many times, which leaves less than a thousandth. */
const NARROWINGS = 15
const GOLDEN = (Math.sqrt(5) - 1) / 2
const leastOf = (cost: (x: number) => number, from: number, to: number): number => {
  let [low, high] = [from, to]
  let [a, b] = [high - GOLDEN * (high - low), low + GOLDEN * (high - low)]
  let [costA, costB] = [cost(a), cost(b)]
  for (let i = 0; i < NARROWINGS; i++) {
    if (costA < costB) { [high, b, costB] = [b, a, costA]; a = high - GOLDEN * (high - low); costA = cost(a) }
    else { [low, a, costA] = [a, b, costB]; b = low + GOLDEN * (high - low); costB = cost(b) }
  }
  return (low + high) / 2
}
/** A leg is never quite straight, and folds no further than until the calf meets the thigh: metres between hip and ankle. */
const LEG = (THIGH + SHIN) * 0.995
const FOLDED = 0.22
/** A foot in the air that is too close is pushed away from here, metres above the hip: mostly down, and never from one side to the other at once. */
const PUSHED_FROM = 0.3
/** One that goes up past the hip all the same comes out above it no faster than this, m/s: meanwhile the leg folds further than it should. */
const PUSH_RATE = 8
/** The waist lets the hips sink this far to reach the ground with both feet, or rise above the one below, and further above one that is too close. Metres. */
const WAIST = { down: 0.06, up: 0.02, most: 0.12, soft: 0.01 } as const
/** A foot in the air holds the hips down less, for every metre that it is lifted: it comes closer instead. */
const FREE = 1
/**
 * Knees point outward a little, and more the closer they would get to the ground otherwise, as those of somebody who walks
 * crouched: from `high` above it on, metres, up to `most` for one that would be `low`. Radians.
 */
const KNEES = { outward: 0.22, most: 1.2, high: 0.3, low: -0.12 } as const
/**
 * Not into ground that rises beside the foot, as on the upper side of somebody who walks along a slope: a knee turns outward less if
 * the ground out there is higher than below the foot by `from`, and not at all from `to` on. Metres.
 */
const RISING = { from: 0.02, to: 0.08 } as const
/** With the heel right below the hip a knee could point anywhere. It swings to the other side no faster than this, radians per second. */
const KNEE_RATE = 25
/** Steepest foot, on its toes and on its heel, radians. A foot turns by one radian only if that brings it closer by more than `costs`, metres. */
const ROLLING = { toes: 1.1, heel: 0.6, costs: 0.03 } as const
/** From this height on, metres, a foot in the air gets ready for the ground: what the leg does not reach must not come as a jerk when it lands. */
const NEAR_GROUND = 0.06

/** The foot rolls over a sole that lies on the slope. */
export const ankleOf = ({ at, yaw, tilt, slope }: FootPose): Vec3 => {
  const { ahead, up } = ankleAt(tilt)
  const [sin, cos] = [Math.sin(slope), Math.cos(slope)]
  return add(at, add(scale(aheadOf(yaw), ahead * cos - up * sin), scale(UP, up * cos + ahead * sin)))
}
const jointOf = (pelvis: BonePose, side: Side): Vec3 => add(pelvis.position, rotate(pelvis.rotation, vec3(signOf(side) * BODY.hip.x, 0, 0)))

/** Height above an ankle at which a leg of this length has its hip, or 0 if the hip is further to the side than that. */
const heightOf = (leg: number, hip: Vec3, ankle: Vec3): number => Math.sqrt(Math.max(0, leg * leg - (ankle.x - hip.x) ** 2 - (ankle.z - hip.z) ** 2))

/** Hips above stretched legs: with the feet far apart they are lower than those of somebody who stands. And above folded ones: nobody sits on their heels while they walk. */
export const lowered = (pelvis: BonePose, feet: readonly (readonly [Side, FootPose])[]): BonePose => {
  const { y } = pelvis.position
  const [reachable, least] = feet.reduce(([lowest, highest], [side, foot]) => {
    const [joint, ankle] = [jointOf(pelvis, side), ankleOf(foot)]
    const folded = heightOf(FOLDED, joint, ankle)
    return [
      softMin(lowest, ankle.y + heightOf(LEG, joint, ankle) - (joint.y - y) + foot.lifted * FREE, WAIST.soft),
      // A foot in the air goes down first.
      folded > 0 ? Math.max(highest, ankle.y - foot.lifted + folded - (joint.y - y)) : highest,
    ] as const
  }, [y + WAIST.up, -Infinity] as readonly [number, number])
  return { ...pelvis, position: { ...pelvis.position, y: Math.max(reachable, y - WAIST.down, Math.min(least, y + WAIST.most)) } }
}
/** A foot in the air passes below a hip that is too close, as far as there is room below the foot. */
const unfolded = (ankle: Vec3, hip: Vec3, lifted: number): Vec3 => {
  if (lifted === 0 || length(sub(ankle, hip)) >= FOLDED) return ankle
  const from = add(hip, vec3(0, PUSHED_FROM, 0))
  const way = normalize(sub(ankle, from))
  const off = way.y * PUSHED_FROM
  const out = add(from, scale(way, Math.sqrt(off * off + FOLDED * FOLDED - PUSHED_FROM * PUSHED_FROM) - off))
  return lerp3(ankle, out, Math.min(1, lifted / Math.max(1e-6, ankle.y - out.y)))
}

/**
 * How far a foot on the ground has to roll so that the leg reaches it, radians: onto the toes (+) behind the body, onto the heel (-)
 * ahead of it. It goes for the least sum of what is missing and of what it rolls for that, so that it neither hangs in the air
 * nor turns a lot for little.
 */
export const rollToReach = (side: Side, pelvis: BonePose, foot: FootPose): number => {
  const share = 1 - clamp01(foot.lifted / NEAR_GROUND)
  const hip = jointOf(pelvis, side)
  const missing = (tilt: number): number => Math.max(0, length(sub(ankleOf({ ...foot, tilt }), hip)) - LEG)
  if (share === 0 || missing(foot.tilt) === 0) return 0
  const cost = (tilt: number): number => Math.hypot(missing(tilt), (tilt - foot.tilt) * ROLLING.costs)
  const [heel, toes] = [leastOf(cost, -ROLLING.heel, Math.min(0, foot.tilt)), leastOf(cost, Math.max(0, foot.tilt), ROLLING.toes)]
  return ((cost(heel) < cost(toes) ? heel : toes) - foot.tilt) * share
}

/** Height of a point above the slope that a foot stands on, metres. */
const aboveGround = (point: Vec3, { at, yaw, slope }: FootPose): number => point.y - at.y - Math.tan(slope) * dot(sub(point, at), aheadOf(yaw))
/**
 * Where a knee points: ahead of a leg that stands, below one whose foot is up in the air behind the hip, and above one that is lifted
 * ahead. Those of somebody who crouches turn outward instead of going into the ground.
 */
const kneeOf = (side: Side, hip: Vec3, ankle: Vec3, hips: number, foot: FootPose, footing: Footing | null): Vec3 => {
  const [leg, ahead] = [normalize(sub(ankle, hip)), aheadOf(hips)]
  const front = add(ahead, scale(UP, Math.max(dot(leg, ahead), -clamp01(foot.lifted / NEAR_GROUND))))
  const turned = (outward: number): Vec3 => add(scale(front, Math.cos(outward)), scale(rightOf(hips), signOf(side) * Math.sin(outward)))
  const usual = bend(hip, ankle, THIGH, SHIN, turned(KNEES.outward)).joint
  const close = 1 - smoothstep(KNEES.low, KNEES.high, aboveGround(usual, foot))
  // Only those who crouch get this far, so the ground is asked for seldom.
  const free = close > 0 && footing ? 1 - smoothstep(RISING.from, RISING.to, risingAt(bend(hip, ankle, THIGH, SHIN, turned(KNEES.most)).joint, foot, footing)) : 1
  return square(turned(lerp(KNEES.outward, KNEES.most, close * free)), leg)
}
/** How much higher the ground is below this point than the slope of the foot says, metres. */
const risingAt = (point: Vec3, foot: FootPose, footing: Footing): number => {
  const ground = footing(point.x, point.z)
  return ground === null ? 0 : aboveGround(point, foot) - (point.y - ground)
}
/** From one direction to another around this line, but no further than `most` radians. */
const swungAround = (line: Vec3, from: Vec3, to: Vec3, most: number): Vec3 => {
  const front = square(from, line)
  const aside = cross(line, front)
  const turn = clamp(Math.atan2(dot(to, aside), dot(to, front)), -most, most)
  return add(scale(front, Math.cos(turn)), scale(aside, Math.sin(turn)))
}

/** What a leg goes on from: where the knee points, seen from the hips, and how far the foot is pushed away from the hip, metres. */
export interface LegState { readonly knee: Vec3; readonly pushed: Vec3 }
export interface Leg extends LegState { readonly bones: readonly (readonly [Bone, BonePose])[] }
/** The leg in the picture before, `dt` seconds ago. */
export interface LegBefore { readonly leg: LegState | null; readonly dt: number }

/**
 * Thigh, shin, foot and toes between the hip and the ground. `hips` is their direction, `view` that of a kick. The knees keep out of the ground
 * of `footing`. `seated`, 0..1: the front of a thigh that lies on a seat looks up, also when the knee is above the hip.
 */
export const legPose = (
  side: Side, pelvis: BonePose, foot: FootPose, hips: number, kick: Swing | null, view: number, { leg: before, dt }: LegBefore, footing: Footing | null = null, seated = 0,
): Leg => {
  const [hip, usual] = [jointOf(pelvis, side), ankleOf(foot)]
  const away = sub(unfolded(usual, hip, foot.lifted), usual)
  const pushed = before ? moveToward(before.pushed, away, PUSH_RATE * dt) : away
  const standing = { ...foot, ankle: add(usual, pushed) }
  const target = kick ? kickedFoot(standing, hip, kick, view) : standing
  const wanted = kneeOf(side, hip, target.ankle, hips, foot, footing)
  const knee = before ? swungAround(normalize(sub(target.ankle, hip)), rotate(quatFromYaw(hips), before.knee), wanted, KNEE_RATE * dt) : wanted
  const { joint, end } = bend(hip, target.ankle, THIGH, SHIN, knee)
  const ahead = aheadOf(target.yaw)
  // The front of a bone is a quarter turn up from where it points: ahead for a leg that stands, up for a thigh that lies on a seat, and back for one whose knee is far above the hip.
  const frontOf = (bone: Vec3): Vec3 => (seated === 0 ? ahead : lerp3(ahead, sub(scale(UP, dot(bone, ahead)), scale(ahead, bone.y)), seated))
  const [thigh, shin] = [sub(joint, hip), sub(end, joint)].map(normalize) as [Vec3, Vec3]
  const pitched = (angle: number): BonePose['rotation'] => quatMultiply(quatFromYaw(target.yaw), quatFromAxis(vec3(1, 0, 0), target.slope - angle))
  const rotation = pitched(target.tilt)
  return {
    knee: rotate(quatFromYaw(-hips), knee), pushed,
    bones: [
      [`${side}:thigh`, boneAlong(hip, thigh, frontOf(thigh))],
      [`${side}:shin`, boneAlong(joint, shin, frontOf(shin))],
      [`${side}:foot`, { position: end, rotation }],
      [`${side}:toes`, { position: add(end, rotate(rotation, vec3(0, TOES.up - BODY.ankle, -TOES.ahead))), rotation: pitched(toePitch(target.tilt)) }],
    ],
  }
}
