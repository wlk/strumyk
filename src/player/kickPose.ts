import { add, clamp, clamp01, dot, length, lerp, lerp3, minimumJerk, scale, smoothstep, sub, turnBetween, vec3, type Vec3 } from '../core/math'
import type { FootPose } from './gait'
import { aheadOf, rightOf } from './head'
import { KICK, kickTimes, LEG_REACH, throughOf } from './kick'
import { BODY, SHIN, signOf, SOLE, THIGH, type Side } from './skeleton'

/** A kick, for those who draw it. */
export interface Swing {
  /** The leg that kicks. The other one carries the body: where it is, or `onto` this spot, where it comes down first. */
  readonly side: Side
  readonly onto: Vec3 | null
  /** The leg of a walker swings through from where the walk has left it, behind the body. That of somebody who stands is drawn back first. */
  readonly walking: boolean
  /** Seconds since it began. */
  readonly time: number
  /** Where the middle of the sole lands, and how far above the ground that is. */
  readonly at: Vec3
  readonly over: number
  /** People swing at things from behind, sweep through leaves along the ground, and stamp on ice from above. Or they set the sole against a rock and push. */
  readonly from: 'behind' | 'along' | 'above' | 'against'
  /** How fast the boot goes on after that, compared with one that meets nothing: 0 if it is stopped. */
  readonly goesOn: number
  /** 0..1: less than 1 for a moment if something else ends the kick early. */
  readonly share: number
}

const UP = vec3(0, 1, 0)
const NOWHERE = vec3(0, 0, 0)
/**
 * A leg seen from the side, radians: how far the thigh is ahead of hanging straight down, how far the knee is bent, and how the ankle
 * is stretched, toes down (+) or up (-), compared with a foot at a right angle to the shin. `aside`: the ankle to the right of the hip, metres.
 */
interface Leg { readonly thigh: number; readonly knee: number; readonly ankle: number; readonly aside: number }
/**
 * How the leg is drawn back, or lifted with the knee ahead: the thigh until it `turns`, and the knee until it `bends` no further, seconds.
 * Behind the body the thigh is on its way forward long before that, so that the shin comes last and fastest, like the end of a whip.
 */
const DRAWN = {
  behind: { thigh: 0, knee: 1.1, ankle: -0.25, turns: 0.12, bends: 0.2 },
  along: { thigh: 0, knee: 0.75, ankle: -0.25, turns: 0.12, bends: 0.18 },
  above: { thigh: 1.15, knee: 1.45, ankle: 0, turns: 0.19, bends: 0.19 },
  // As for a kick: only when the key is still held then it becomes clear that it is none.
  against: { thigh: 0, knee: 1.1, ankle: -0.25, turns: 0.12, bends: 0.2 },
} as const
/** The boot of a walker comes from further up behind the body. Only a leg that is bent less than that of somebody who stands brings it low through the leaves. Radians. */
const WALKED_THROUGH = 0.5
const drawnFor = (from: Swing['from'], walking: boolean) => (from === 'along' && walking ? { ...DRAWN.along, knee: WALKED_THROUGH } : DRAWN[from])
/**
 * The foot of a walker carries the body, or goes on with its step, and begins to follow the kick within this time, seconds. `knee`:
 * how far the leg is bent then, radians. That of the real one changes too fast when the leg is nearly straight.
 */
const WALKED = { from: 0.04, until: 0.14, bends: 0.07, knee: 0.2 } as const
/** The thigh slows down before the boot lands. Its speed then, compared with that of a thigh that moves evenly. */
const THIGH_LEFT = 0.7
/** Pitch of the boot when it lands, toes up, radians. */
const LANDING_TILT = -0.15
/** A low rock is pushed with the toes, and a high one with the whole sole: pitch of the boot, radians, for so much of the rock below its middle, metres. */
const AGAINST = { low: -0.2, high: -0.75, from: 0.06, to: 0.22 } as const
export const tiltAgainst = (over: number): number => lerp(AGAINST.low, AGAINST.high, clamp01((over - AGAINST.from) / (AGAINST.to - AGAINST.from)))
const tiltFor = ({ from, over }: Swing): number => (from === 'against' ? tiltAgainst(over) : LANDING_TILT)
/** A leg is never quite straight. Radians. */
const STRAIGHT = 0.15
/** Where the leg ends that pushes something along: the thigh that far ahead, and the toes that far up. Radians, from the film. */
const HIGHEST = { thigh: 1.1, tilt: -0.3 } as const
/** A leg that nothing pushes any more rolls to a stop in this time, seconds. */
const COASTS = 0.07
/** On its way back the boot is lifted first, over the edge of the bank: this much above the ground, metres, after this part of the way. */
const BACK = { lift: 0.16, ahead: 0.25 } as const
/** A boot seen from the ankle, its room above the ground, and how far above that it already begins to rise, metres: nobody lets it bounce. */
const BOOT = { heel: 0.07, toes: 0.18, clear: 0.012, warned: 0.05 } as const

/** The leg of somebody with the hip here, who kicks in this direction. */
const legsFrom = (hip: Vec3, yaw: number) => ({
  /** The angles that bring the ankle to this place, or as close to it as a leg of this length gets. `tilt` is the pitch of the foot. */
  to(place: Vec3, tilt: number, longest = THIGH + SHIN): Leg {
    const way = sub(place, hip)
    const [ahead, down] = [dot(way, aheadOf(yaw)), -way.y]
    const far = clamp(Math.hypot(ahead, down), 0.2, longest)
    const between = (a: number, b: number, opposite: number): number => Math.acos(clamp((a * a + b * b - opposite * opposite) / (2 * a * b), -1, 1))
    const [thigh, knee] = [Math.atan2(ahead, down) + between(THIGH, far, SHIN), Math.PI - between(THIGH, SHIN, far)]
    return { thigh, knee, ankle: tilt + thigh - knee, aside: dot(way, rightOf(yaw)) }
  },
  /** The angles of a leg that points to this place, but is nearly straight. */
  toward(place: Vec3, tilt: number): Leg {
    const way = sub(place, hip)
    const thigh = Math.atan2(dot(way, aheadOf(yaw)), -way.y) + WALKED.knee / 2
    return { thigh, knee: WALKED.knee, ankle: tilt + thigh - WALKED.knee, aside: dot(way, rightOf(yaw)) }
  },
  /** The other way round. */
  ankle({ thigh, knee, aside }: Leg): Vec3 {
    const shin = thigh - knee
    const [ahead, down] = [THIGH * Math.sin(thigh) + SHIN * Math.sin(shin), THIGH * Math.cos(thigh) + SHIN * Math.cos(shin)]
    return add(hip, add(scale(rightOf(yaw), aside), add(scale(aheadOf(yaw), ahead), scale(UP, -down))))
  },
})
type Legs = ReturnType<typeof legsFrom>
const tiltOf = ({ thigh, knee, ankle }: Leg): number => ankle - thigh + knee
/** With the ankle here, as stretched as that of a leg between these two. */
const legAt = (legs: Legs, place: Vec3, from: Leg, to: Leg, share: number): Leg => ({ ...legs.to(place, 0), ankle: lerp(from.ankle, to.ankle, share) })
/** The ankle above a sole that lands here. */
const above = (swing: Swing, yaw: number): Vec3 => {
  const { at } = swing
  const [sin, cos] = [Math.sin(tiltFor(swing)), Math.cos(tiltFor(swing))]
  return add(at, add(scale(aheadOf(yaw), BODY.ankle * sin - SOLE * cos), scale(UP, BODY.ankle * cos + SOLE * sin)))
}

/** From rest to rest with the speed `left` at the end. */
const hurled = (s: number, left: number): number => s * s * (3 - left - (2 - left) * s)
const isSwungThrough = ({ walking, from }: Swing): boolean => walking && from !== 'above'
/** The leg between the moment in which the key was pressed and the one in which the boot lands. */
const forward = (legs: Legs, rest: Leg, goal: Leg, swing: Swing): Leg => {
  const { time, from } = swing
  const [{ lands }, { turns, bends, ...drawn }] = [KICK, drawnFor(from, swing.walking)]
  const lifts = isSwungThrough(swing) ? WALKED.bends : 0
  // To the side only when it has passed the other leg.
  const [back, aside] = [minimumJerk((time - lifts) / (turns - lifts)), lerp(rest.aside, goal.aside, smoothstep(turns, lands, time) ** 2)]
  const rises = from === 'above' ? clamp01((time - turns) / (lands - turns)) : 0
  // The boot stamps along a straight line, faster and faster.
  if (rises > 0) return legAt(legs, lerp3(legs.ankle({ ...drawn, aside }), legs.ankle({ ...goal, aside }), rises ** 3), { ...drawn, aside }, goal, rises)
  const s = clamp01((time - bends) / (lands - bends))
  return {
    thigh: lerp(isSwungThrough(swing) ? rest.thigh : lerp(rest.thigh, drawn.thigh, back), goal.thigh, hurled(clamp01((time - turns) / (lands - turns)), THIGH_LEFT)),
    knee: time < bends ? lerp(rest.knee, drawn.knee, minimumJerk((time - lifts) / (bends - lifts))) : lerp(drawn.knee, goal.knee, s * s),
    ankle: lerp(lerp(rest.ankle, drawn.ankle, back), goal.ankle, smoothstep(bends, lands, time)), aside,
  }
}
/** From one angle to another in so many seconds, or sooner: it begins with this speed and comes to rest without turning back. */
const slowed = (from: number, to: number, speed: number, time: number, seconds: number): number => {
  const way = to - from
  const lasts = way * speed > 0 ? Math.min(seconds, (2 * way) / speed) : seconds
  const s = clamp01(time / Math.max(1e-6, lasts))
  return from + way * s * s * (3 - 2 * s) + (way * speed > 0 ? speed * lasts * s * (1 - s) ** 2 : 0)
}
/**
 * After the boot has landed the leg goes on with what is left of its speed. If nothing stops it, the hip pushes on until the leg is
 * nearly straight and well up in the air. `thigh`: where that came from. One that is further up already, on a bank or below a bent body,
 * goes no higher: the knee stretches while it comes down again, or the boot would end next to the shoulder.
 */
const beyond = (goal: Leg, thigh: number, { goesOn, from, walking, time }: Swing): Leg => {
  // A stamp that meets no ice any more goes on like a kick.
  const [{ lands }, { highest }, through, { knee, turns, bends }] = [KICK, kickTimes(goesOn), throughOf(goesOn), drawnFor(from === 'above' ? 'behind' : from, walking)]
  const [since, lasts] = [time - lands, highest - lands]
  const speed = { thigh: (goesOn * THIGH_LEFT * (goal.thigh - thigh)) / (lands - turns), knee: (goesOn * 2 * (goal.knee - knee)) / (lands - bends) }
  const coasted = { thigh: Math.min(goal.thigh + (speed.thigh * COASTS) / 2, Math.max(goal.thigh, HIGHEST.thigh)), knee: Math.max(STRAIGHT, goal.knee + (speed.knee * COASTS) / 2) }
  const end = { thigh: lerp(coasted.thigh, HIGHEST.thigh, through), knee: lerp(coasted.knee, STRAIGHT, through) }
  const leg = { thigh: slowed(goal.thigh, end.thigh, speed.thigh, since, lasts), knee: slowed(goal.knee, end.knee, speed.knee, since, lasts) }
  return { ...goal, ...leg, ankle: lerp(goal.ankle, HIGHEST.tilt + leg.thigh - leg.knee, through * smoothstep(0, lasts, since)) }
}
/** Back to where the foot stood, on a curve that begins upward. */
const backward = (legs: Legs, rest: Leg, end: Leg, share: number): Leg => {
  const [from, to] = [legs.ankle(end), legs.ankle(rest)]
  const over = { ...lerp3(from, to, BACK.ahead), y: Math.max((from.y + to.y) / 2, to.y + BACK.lift) }
  return legAt(legs, lerp3(lerp3(from, over, share), lerp3(over, to, share), share), end, rest, share)
}

/** How far the boot would go into the ground, which leads from where it stood to where it lands, and on behind the body as steep as it is there. */
const sunk = (ankle: Vec3, tilt: number, foot: FootPose, { at, over, time, goesOn }: Swing, yaw: number): number => {
  const ahead = aheadOf(yaw)
  const [gone, way] = [dot(sub(ankle, foot.at), ahead), Math.max(0.1, dot(sub(at, foot.at), ahead) - SOLE)]
  const ground = gone < 0 ? foot.at.y + gone * Math.tan(foot.slope) : lerp(foot.at.y, at.y - over, Math.min(1, gone / way))
  const lowest = ankle.y - BODY.ankle * Math.cos(tilt) - Math.max(BOOT.toes * Math.sin(tilt), -BOOT.heel * Math.sin(tilt))
  const [deep, warned] = [ground + BOOT.clear - lowest, BOOT.warned * Math.sin(Math.PI * clamp01(time / kickTimes(goesOn).seconds))]
  return deep >= warned ? deep : deep <= -warned ? 0 : (deep + warned) ** 2 / (4 * warned)
}

/** Where the ankle is, and how the foot is turned. */
export interface KickedFoot { readonly ankle: Vec3; readonly yaw: number; readonly tilt: number; readonly slope: number }
/** The foot of the leg that kicks. `foot` is where it would be without the kick, `hip` the joint above it, `yaw` the direction of the kick. */
export const kickedFoot = (foot: FootPose & { readonly ankle: Vec3 }, hip: Vec3, swing: Swing, yaw: number): KickedFoot => {
  const { time } = swing
  const [{ swings, lands }, { leaves, seconds }] = [KICK, kickTimes(swing.goesOn)]
  const legs = legsFrom(hip, yaw)
  const flat = foot.tilt - foot.slope
  const [rest, goal] = [legs.to(foot.ankle, flat), legs.to(above(swing, yaw), tiltFor(swing), LEG_REACH.longest)]
  const walked = isSwungThrough(swing) ? legs.toward(foot.ankle, flat) : null
  const share = swing.share * (walked ? smoothstep(WALKED.from, WALKED.until, time) : 1)
  const back = minimumJerk((time - leaves) / (seconds - leaves))
  const end = beyond(goal, walked?.thigh ?? DRAWN.behind.thigh, swing)
  const leg = time < lands ? forward(legs, walked ?? rest, goal, swing) : back > 0 ? backward(legs, rest, end, back) : end
  const [ankle, tilt] = [legs.ankle(leg), tiltOf(leg)]
  return {
    ankle: lerp3(foot.ankle, add(ankle, vec3(0, sunk(ankle, tilt, foot, swing, yaw), 0)), share), tilt: lerp(flat, tilt, share), slope: 0,
    yaw: foot.yaw + turnBetween(foot.yaw, yaw) * minimumJerk(time / swings) * (1 - back) * share,
  }
}

/** What the rest of the body does with it. */
export interface Kicking {
  /** +1 for the right leg, -1 for the left one. */
  readonly sign: number
  /** How far the leg is behind (-) or ahead (+): arms and hips turn against it, and the back leans away. 1 is where the boot lands. */
  readonly leg: number
  /** How much of the weight is on the other leg, 0..1. */
  readonly onOther: number
  /** The whole body goes along to what is too far for the leg alone, metres. */
  readonly along: Vec3
}
export const NOT_KICKING: Kicking = Object.freeze({ sign: 1, leg: 0, onOther: 0, along: NOWHERE })
/** How far the leg is ahead when it is drawn back or lifted. */
const LEG = { behind: -0.3, along: -0.3, above: 0.3, against: -0.3 } as const
/** And so much further where a leg ends that swings through. */
const FURTHER = 0.35
/** The body still goes on a little when the boot lands: so much of its way is behind it then. */
const GONE = minimumJerk(KICK.lands / KICK.settles)
/** What the leg does not reach from here. */
const missing = (swing: Swing, feet: Vec3, yaw: number): Vec3 => {
  const { hip, longest, along } = LEG_REACH
  const joint = add(feet, add(scale(aheadOf(yaw), hip.ahead), add(scale(rightOf(yaw), signOf(swing.side) * hip.aside), scale(UP, hip.up))))
  const way = sub(above(swing, yaw), joint)
  const far = length(way)
  return scale(way, clamp(far - longest, 0, along) / Math.max(1e-6, far))
}
/** `feet` is the point between the feet, `yaw` the direction of the kick. */
export const kickedBody = (swing: Swing, feet: Vec3, yaw: number): Kicking => {
  const { side, time, from, share, goesOn } = swing
  const [{ lands, settles }, { highest, leaves, seconds }] = [KICK, kickTimes(goesOn)]
  const back = (1 - minimumJerk((time - leaves) / (seconds - leaves))) * share
  const [sign, drawn, { turns }] = [signOf(side), LEG[from], DRAWN[from]]
  return {
    sign, leg: (time < turns ? drawn * minimumJerk(time / turns) : lerp(drawn, 1, smoothstep(turns, lands, time)) + FURTHER * throughOf(goesOn) * smoothstep(lands, highest, time)) * back,
    onOther: minimumJerk(time / lands) * back, along: scale(missing(swing, feet, yaw), (minimumJerk(time / settles) / GONE) * back),
  }
}

/** The head goes over the leg that stands, whose knee bends a little: metres. */
const HEAD = { aside: 0.04, down: 0.02 } as const
export const headDuring = ({ sign, onOther, along }: Kicking, yaw: number): Vec3 =>
  add(along, add(scale(rightOf(yaw), -sign * onOther * HEAD.aside), scale(UP, -onOther * HEAD.down)))
