import { add, clamp, clamp01, dot, length, lerp, lerp3, moveToward, normalize, quatFromAxis, quatFromYaw, quatInverse, quatMultiply, rotate, scale, smoothstep, softMin, sub, turnBetween, vec3, type Muscles, type Vec3 } from '../core/math'
import type { Footing } from './foothold'
import { ankleAt, toePitch } from './footRoll'
import type { FootPose } from './gait'
import { aheadOf, rightOf } from './head'
import { kickedFoot, type Swing } from './kickPose'
import { angleAround, bend, BODY, boneAlong, hingeOn, SHIN, signOf, square, THIGH, TOES, turnedAround, type Bone, type BonePose, type Hinge, type Side } from './skeleton'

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
/** The back of somebody who crouches keeps the hips so much further up, metres: it follows slowly. */
const FOLDED_ROOM = 0.06
/**
 * Before it is stretched a leg in the air opens its knee more slowly, `over` this part of its length: or one that a foot leaves behind snapped
 * straight. But not a leg that still pushes the body off: its foot has hardly left the ground. Metres.
 */
const OPENS = { over: 0.16, from: 0.01, to: 0.06 } as const
/** A foot in the air that is too close is pushed away from here, metres above the hip: mostly down, and never from one side to the other at once. */
const PUSHED_FROM = 0.3
/** And around the hip as soon as it is this far above the ground: it comes down where it has to. And only if it is this much too close, or it would jump there. Metres. */
const AROUND_FROM = 0.03
const AROUND_WITHIN = 0.03
/** One that goes up past the hip all the same comes out above it no faster than this, m/s: meanwhile the leg folds further than it should. */
const PUSH_RATE = 4
/** The waist lets the hips sink this far to reach the ground with both feet, or rise above the one below, and further above one that is too close. Metres. */
const WAIST = { down: 0.06, up: 0.02, most: 0.12, soft: 0.01 } as const
/** A foot in the air holds the hips down less, for every metre that it is lifted: it comes closer instead. */
const FREE = 1
/**
 * A knee points where the foot does, as far as the hip turns, and a little further outward: more the closer it would get to the ground
 * otherwise, as those of somebody who walks crouched, from `high` above it on, metres, up to `most` for one that would be `low`. Radians
 * away from where the hips point.
 */
const KNEES = { outward: 0.1, most: 0.95, high: 0.3, low: -0.1, hip: 0.6 } as const
/**
 * Not into ground that rises beside the foot, as on the upper side of somebody who walks along a slope: a knee turns outward less if
 * the ground out there is higher than below the foot by `from`, and not at all from `to` on. Metres.
 */
const RISING = { from: 0.02, to: 0.08 } as const
/**
 * A thigh that would lie along a chest which bends down to it goes to its side: turned `outward` by this if the angle between them is only
 * `beside`, and not at all from `clear` on. Radians.
 */
const CHEST = { outward: 0.65, beside: 0.3, clear: 0.75 } as const
/** With the heel right below the hip a knee could point anywhere. It swings to the other side no faster than this: radians per second, and per second squared. */
const KNEE: Muscles = { most: 25, push: 1200 }
/** Steepest foot, on its toes and on its heel, radians. A foot turns by one radian only if that brings it closer by more than `costs`, metres. */
const ROLLING = { toes: 1.3, heel: 0.6, costs: 0.03 } as const
/** The toes of a foot on its way keep this far above the ground, however far the heel comes up, metres: or they were dragged along. */
const TOE_ROOM = 0.02
/** From this height on, metres, a foot in the air gets ready for the ground: what the leg does not reach must not come as a jerk when it lands. */
const NEAR_GROUND = 0.06
/**
 * An ankle bends the toes up toward the shin no further than this, radians: with the weight of the body on it, and in the air, where nothing
 * pushes it. A knee that goes further ahead takes the heel along. Boots leave less than bare feet.
 */
const ANKLE = { standing: 0.7, lifted: 0.3 } as const
/**
 * A foot that points elsewhere than the knee is turned by this `share` in the shin, and by the rest in the ankle. From `most` on, radians, the shin turns
 * less again, and not at all for a foot that points backwards: both ways round are as far for that one, and a shin that took the other one flipped over.
 */
const SHIN_TURNS = { share: 0.5, most: 1.2 } as const
const shinTurned = (against: number): number => {
  const far = Math.abs(against)
  return SHIN_TURNS.share * Math.sign(against) * Math.min(far, (SHIN_TURNS.most * (Math.PI - far)) / (Math.PI - SHIN_TURNS.most))
}
/** How much a knee points down or up if it does not turn outward: down below a foot that is up in the air behind the hip, up above one that is lifted ahead. */
const kneeAhead = (leg: Vec3, hips: number, lifted: number): Vec3 => {
  const ahead = aheadOf(hips)
  return add(ahead, scale(UP, Math.max(dot(leg, ahead), -clamp01(lifted / NEAR_GROUND))))
}

/** The foot rolls over a sole that lies on the slope. */
export const ankleOf = ({ at, yaw, tilt, slope }: FootPose): Vec3 => {
  const { ahead, up } = ankleAt(tilt)
  const [sin, cos] = [Math.sin(slope), Math.cos(slope)]
  return add(at, add(scale(aheadOf(yaw), ahead * cos - up * sin), scale(UP, up * cos + ahead * sin)))
}
/** A foot that turns to this tilt: over its sole on the ground, and around its ankle in the air, as far as there is room for the toes. */
export const tilted = (foot: FootPose, tilt: number): FootPose => {
  const rolled = { ...foot, tilt }
  const off = sub(ankleOf(rolled), ankleOf(foot))
  if (foot.lifted === 0 || off.y <= 0) return rolled
  const share = clamp01((foot.lifted - TOE_ROOM) / off.y)
  return { ...rolled, at: sub(foot.at, scale(off, share)), lifted: foot.lifted - off.y * share }
}
const jointOf = (pelvis: BonePose, side: Side): Vec3 => add(pelvis.position, rotate(pelvis.rotation, vec3(signOf(side) * BODY.hip.x, 0, 0)))

/** Height above an ankle at which a leg of this length has its hip, or 0 if the hip is further to the side than that. */
const heightOf = (leg: number, hip: Vec3, ankle: Vec3): number => Math.sqrt(Math.max(0, leg * leg - (ankle.x - hip.x) ** 2 - (ankle.z - hip.z) ** 2))

/** The least height of hips above a foot of a leg that is folded as far as it goes, metres in the world, or null: that one is further to the side. */
export const aboveFolded = (side: Side, pelvis: BonePose, foot: FootPose): number | null => {
  const [joint, ankle] = [jointOf(pelvis, side), ankleOf(foot)]
  const height = heightOf(FOLDED + FOLDED_ROOM, joint, ankle)
  // A foot in the air goes down first.
  return height > 0 ? ankle.y - foot.lifted + height - (joint.y - pelvis.position.y) : null
}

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
/** A foot in the air passes below a hip that is too close, as far as there is room below the foot, and around it for the rest. `aside`: outward. */
const unfolded = (ankle: Vec3, hip: Vec3, lifted: number, aside: Vec3): Vec3 => {
  if (lifted === 0 || length(sub(ankle, hip)) >= FOLDED) return ankle
  const from = add(hip, vec3(0, PUSHED_FROM, 0))
  const way = normalize(sub(ankle, from))
  const off = way.y * PUSHED_FROM
  const out = add(from, scale(way, Math.sqrt(off * off + FOLDED * FOLDED - PUSHED_FROM * PUSHED_FROM) - off))
  const below = lerp3(ankle, out, Math.min(1, lifted / Math.max(1e-6, ankle.y - out.y)))
  const seen = sub(below, hip)
  const along = dot(seen, aside)
  const around = Math.sqrt(Math.max(0, along * along + FOLDED * FOLDED - dot(seen, seen))) - along
  // A foot on the inner side has to go all the way past the hip, and one that is hardly too close need not.
  const needed = clamp01((FOLDED - length(seen)) / AROUND_WITHIN)
  return add(below, scale(aside, Math.max(0, around) * needed * Math.min(1, lifted / AROUND_FROM)))
}

/** A foot in the air that gets out of reach: the knee does not open at once. */
const withinReachOf = (hip: Vec3, ankle: Vec3, lifted: number): Vec3 => {
  const [way, soft] = [sub(ankle, hip), OPENS.over * clamp01((lifted - OPENS.from) / (OPENS.to - OPENS.from))]
  const far = length(way)
  return soft === 0 || far < LEG - soft ? ankle : add(hip, scale(way, softMin(far, LEG, soft) / far))
}

/** Halvings between two angles, which leave less than a thousandth of a radian. */
const HALVINGS = 11
/**
 * How far a foot has to roll onto its toes so that the ankle is not bent further than it can, radians. `knee`: where that points. For somebody
 * who crouches, or walks down a slope, the heel comes up.
 */
const rollForAnkle = (hip: Vec3, foot: FootPose, knee: Vec3): number => {
  const most = lerp(ANKLE.standing, ANKLE.lifted, clamp01(foot.lifted / NEAR_GROUND))
  const isTooFar = (tilt: number): boolean => {
    const ankle = ankleOf(tilted(foot, tilt))
    const shin = sub(bend(hip, ankle, THIGH, SHIN, knee).joint, ankle)
    return Math.atan2(dot(shin, aheadOf(foot.yaw)), shin.y) + foot.slope - tilt > most
  }
  if (foot.tilt >= ROLLING.toes || !isTooFar(foot.tilt)) return 0
  let [bent, free] = [foot.tilt, ROLLING.toes as number]
  for (let i = 0; i < HALVINGS; i++) {
    const middle = (bent + free) / 2
    if (isTooFar(middle)) bent = middle
    else free = middle
  }
  return free - foot.tilt
}
/**
 * How far a foot on the ground has to roll so that the leg reaches it, radians: onto the toes (+) behind the body, onto the heel (-)
 * ahead of it. It goes for the least sum of what is missing and of what it rolls for that, so that it neither hangs in the air
 * nor turns a lot for little. And onto the toes if the ankle cannot bend as far as the leg is bent. `leg`: that of the picture before.
 */
export const rollToReach = (side: Side, pelvis: BonePose, foot: FootPose, hips: number, leg: LegState | null): number => {
  const hip = jointOf(pelvis, side)
  const [ground, ankle] = [rollToGround(hip, foot), rollForAnkle(hip, foot, leg ? rotate(quatFromYaw(hips), leg.knee.points) : aheadOf(hips))]
  return ankle > 0 ? Math.max(ground, ankle) : ground
}
const rollToGround = (hip: Vec3, foot: FootPose): number => {
  const share = 1 - clamp01(foot.lifted / NEAR_GROUND)
  const missing = (tilt: number): number => Math.max(0, length(sub(ankleOf(tilted(foot, tilt)), hip)) - LEG)
  if (share === 0 || missing(foot.tilt) === 0) return 0
  const cost = (tilt: number): number => Math.hypot(missing(tilt), (tilt - foot.tilt) * ROLLING.costs)
  const [heel, toes] = [leastOf(cost, -ROLLING.heel, Math.min(0, foot.tilt)), leastOf(cost, Math.max(0, foot.tilt), ROLLING.toes)]
  return ((cost(heel) < cost(toes) ? heel : toes) - foot.tilt) * share
}

/** Height of a point above the slope that a foot stands on, or will stand on, metres. */
const aboveGround = (point: Vec3, { at, yaw, slope, lifted }: FootPose): number => point.y - at.y + lifted - Math.tan(slope) * dot(sub(point, at), aheadOf(yaw))
/**
 * Where a knee points: ahead of a leg that stands, below one whose foot is up in the air behind the hip, and above one that is lifted
 * ahead. Those of somebody who crouches turn outward instead of going into the ground, or into the chest. `back`: the way up along it.
 */
const kneeOf = (side: Side, hip: Vec3, back: Vec3, ankle: Vec3, hips: number, foot: FootPose, footing: Footing | null): Vec3 => {
  const leg = normalize(sub(ankle, hip))
  const front = kneeAhead(leg, hips, foot.lifted)
  const withFoot = clamp(signOf(side) * turnBetween(foot.yaw, hips), -KNEES.hip, KNEES.hip)
  const turned = (outward: number): Vec3 => add(scale(front, Math.cos(outward)), scale(rightOf(hips), signOf(side) * Math.sin(outward)))
  const natural = withFoot + KNEES.outward
  const usual = bend(hip, ankle, THIGH, SHIN, turned(natural)).joint
  const close = 1 - smoothstep(KNEES.low, KNEES.high, aboveGround(usual, foot))
  // Only those who crouch get this far, so the ground is asked for seldom.
  const free = close > 0 && footing ? 1 - smoothstep(RISING.from, RISING.to, risingAt(bend(hip, ankle, THIGH, SHIN, turned(KNEES.most)).joint, foot, footing)) : 1
  const inTheWay = 1 - smoothstep(CHEST.beside, CHEST.clear, Math.acos(clamp(dot(sub(usual, hip), back) / THIGH, -1, 1)))
  const wide = lerp(natural, KNEES.most, close * free)
  return square(turned(lerp(wide, Math.max(wide, CHEST.outward), inTheWay)), leg)
}
/** How much higher the ground is below this point than the slope of the foot says, metres. */
const risingAt = (point: Vec3, foot: FootPose, footing: Footing): number => {
  const ground = footing(point.x, point.z)
  return ground === null ? 0 : aboveGround(point, foot) - (point.y - ground)
}

/** What a leg goes on from: where the knee points, seen from the hips, and how far the foot is pushed away from the hip, metres. */
export interface LegState { readonly knee: Hinge; readonly pushed: Vec3 }
export interface Leg extends LegState { readonly bones: readonly (readonly [Bone, BonePose])[] }
/** The leg in the picture before, `dt` seconds ago. */
export interface LegBefore { readonly leg: LegState | null; readonly dt: number }

/**
 * Thigh, shin, foot and toes between the hip and the ground. `hips` is their direction, `view` that of a kick. The knees keep out of the ground
 * of `footing`.
 */
export const legPose = (
  side: Side, pelvis: BonePose, foot: FootPose, hips: number, kick: Swing | null, view: number, { leg: before, dt }: LegBefore, footing: Footing | null = null,
): Leg => {
  const [hip, usual] = [jointOf(pelvis, side), ankleOf(foot)]
  const away = sub(unfolded(usual, hip, foot.lifted, scale(rightOf(hips), signOf(side))), usual)
  const pushed = before ? moveToward(before.pushed, away, PUSH_RATE * dt) : away
  const standing = { ...foot, ankle: withinReachOf(hip, add(usual, pushed), foot.lifted) }
  const target = kick ? kickedFoot(standing, hip, kick, view) : standing
  const wanted = kneeOf(side, hip, rotate(pelvis.rotation, UP), target.ankle, hips, { ...foot, yaw: target.yaw }, footing)
  const [turned, line] = [quatFromYaw(hips), normalize(sub(target.ankle, hip))]
  const { points: knee, speed } = before
    ? hingeOn(line, { ...before.knee, points: rotate(turned, before.knee.points) }, wanted, KNEE, dt) : { points: wanted, speed: 0 }
  const { joint, end } = bend(hip, target.ankle, THIGH, SHIN, knee)
  const lower = sub(end, joint)
  // Seen from the hips, because the shin of a runner lies level behind the body: from there the foot points neither to one side nor to the other.
  const against = turnBetween(angleAround(line, kneeAhead(line, hips, foot.lifted), knee), turnBetween(target.yaw, hips))
  const pitched = (angle: number): BonePose['rotation'] => quatMultiply(quatFromYaw(target.yaw), quatFromAxis(vec3(1, 0, 0), target.slope - angle))
  const rotation = pitched(target.tilt)
  return {
    knee: { points: rotate(quatInverse(turned), knee), speed }, pushed,
    bones: [
      // A knee is a hinge: its cap is where it bends to.
      [`${side}:thigh`, boneAlong(hip, sub(joint, hip), knee)],
      [`${side}:shin`, boneAlong(joint, lower, turnedAround(normalize(lower), knee, shinTurned(against)))],
      [`${side}:foot`, { position: end, rotation }],
      [`${side}:toes`, { position: add(end, rotate(rotation, vec3(0, TOES.up - BODY.ankle, -TOES.ahead))), rotation: pitched(toePitch(target.tilt)) }],
    ],
  }
}
