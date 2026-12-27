import { add, clamp, clamp01, cross, dot, length, lerp, normalize, lerp3, scale, smoothstep, softMin, sub, vec3, type Vec3 } from '../core/math'
import type { Segment } from '../physics/physicsWorld'
import { NO_GRIPS, palmOn, type Grips } from './grips'
import type { HandPose } from './handPose'
import { aheadOf, rightOf } from './head'
import { signOf, square, type Side } from './skeleton'
import { closedOn, laidOn, roundSurface } from './touch'

/** The piece of a trunk below somebody who stands on it. `up` and `across` have right angles to its axis. */
interface Crest { readonly middle: Vec3; readonly axis: Vec3; readonly up: Vec3; readonly across: Vec3; readonly radius: number }
/** All that a climb follows from: the places of the feet of the player, where they look when it begins, and what they are going to stand on. */
export interface ClimbPlan { readonly from: Vec3; readonly to: Vec3; readonly yaw: number; readonly wood: Segment | null }
/** Somebody climbs onto a trunk: hands on it if it is high, one foot up, then the body over that foot, and the other foot follows. */
export interface Climb extends ClimbPlan {
  readonly seconds: number
  readonly time: number
  /** The share of the time at which the body begins to rise. */
  readonly rises: number
  /** What they climb onto, if it is a trunk. */
  readonly crest: Crest | null
  /** Where the feet come down, and the hands that press on a high trunk. */
  readonly spots: Readonly<Record<Side, Vec3>>
  readonly grips: Grips
  /** Level direction in which the head goes ahead, shorter for somebody who does not look where they climb. */
  readonly over: Vec3
}

const UP = vec3(0, 1, 0)
const NOWHERE = vec3(0, 0, 0)
/** How long it takes, and how much longer for every metre up. */
const SECONDS = { least: 0.5, perMetre: 0.6 } as const
/** The body goes up, and then ahead: shares of the time. `from` with the hands on the trunk; without them it waits for the first foot. */
const RISE = { from: 0.2, to: 0.92 } as const
const AHEAD = { from: 0.38, to: 1 } as const
/**
 * The way of the first foot takes so many seconds, and more for every metre up. On a high trunk it comes later: it lands when the
 * body has risen so far that it has to be only `highest` metres above the ground that the player could stand on. No knee bends further.
 */
const FIRST = { least: 0.26, perMetre: 0.35, most: 0.5, highest: 0.34 } as const
/** The way of the other one takes so many seconds, and ends at this share of the whole time. */
const SECOND = { seconds: 0.5, lands: 0.97 } as const
/**
 * Feet stand on their toes until the body is so much higher, metres, at this pitch, radians. Then they hang below it with the
 * knees a little bent: this much higher than a stretched leg would reach, metres, after so many seconds. `sure`: the part of that
 * height that they reach without effort.
 */
const TIPTOE = { height: 0.1, sure: 0.9, tilt: 1, relaxed: 0.07, seconds: 0.14 } as const
/**
 * A foot goes up in front of the trunk, then over the near side of it, and comes down from above. The two bends of that curve:
 * shares of the way ahead and of the height, and metres above the bark. A foot that comes from behind gets past the hips while it is
 * still low: the first bend leads it this far `ahead` of them, metres. Pitch of the foot in radians: toes down (+) or up (-).
 */
const CURVE = { up: 0.55, over: 0.4, above: 0.19, along: 0.4, highest: 0.8, ahead: 0.1 } as const
const PITCH = { hanging: 0.6, landing: -0.25, from: 0.1, to: 0.6 } as const
/**
 * Heel, ball and tip of a boot, seen from the ankle, and the room between them and the bark on the way and in the end, when it gives
 * way a little. A foot that stood so close to the trunk, or under it, that its tip would not get past it is drawn back first, with
 * this much `spare` room, within so many seconds. It goes over the trunk when its tip is higher than the middle by this part of the
 * radius, `over`. Metres.
 */
const BOOT = { sole: [-0.05, 0.115, 0.18], heel: 0.05, tip: 0.18, room: [0.015, -0.012], spare: 0.02, seconds: 0.14, over: 0.5 } as const
/** Halvings that find out when a foot is that high. */
const ROUNDS = 8
/** Half the distance between the feet, how far the ankles are behind the crest, and how far down from the crest a foot can stand: metres and radians. */
const FEET = { apart: 0.1, ahead: -0.05, steepest: 0.5 } as const
/** Trunks lower than this take no hands, metres: a foot is enough. Nor do those that somebody climbs who looks elsewhere: cosine of the angle. */
const HANDS_FROM = { height: 0.7, facing: 0.5 } as const
/**
 * Hands are as far apart as the shoulders, on the far side of the crest, with the fingers a little outward: metres and radians.
 * They get there in so many seconds, and leave when the eyes are further above the bark than the arms are long, metres.
 */
const HANDS = { apart: 0.2, ahead: 0.04, steepest: 0.7, outward: 0.2, seconds: 0.24, far: 0.88 } as const
/**
 * How far the head goes ahead and down, and how far the back bends, over a low trunk and over one that takes the hands: metres and
 * radians. All of that only as far as there is room: `clear` stays between the eyes and the height of the bark. The first foot
 * carries for this share of the time before the body straightens up. `upright`: a back that does not bend at all is left alone.
 */
const LEAN = { low: 0.3, high: 0.75, ahead: [0.12, 0.3], down: [0.05, 0.3], bend: [0.3, 1], clear: 0.42, soft: 0.05, stays: 0.06, upright: -0.05 } as const
/** Eyes above the feet, metres. */
const EYES = 1.64

const crestAt = (to: Vec3, { a, b, radius }: Segment): Crest => {
  const axis = normalize(sub(b, a))
  const up = square(UP, axis)
  return { middle: add(a, scale(axis, dot(sub(to, a), axis))), axis, up, across: cross(axis, up), radius }
}
/** The bark at this level distance from the crest, and the direction out of it there. */
const barkAt = ({ middle, axis, up, across, radius }: Crest, off: Vec3, steepest: number): { readonly at: Vec3; readonly out: Vec3 } => {
  const angle = clamp(dot(off, across) / radius, -steepest, steepest)
  const out = add(scale(up, Math.cos(angle)), scale(across, Math.sin(angle)))
  return { at: add(add(middle, scale(axis, dot(off, axis))), scale(out, radius)), out }
}
const offBy = (yaw: number, side: Side, { apart, ahead }: { readonly apart: number; readonly ahead: number }): Vec3 =>
  add(scale(rightOf(yaw), signOf(side) * apart), scale(aheadOf(yaw), ahead))

const pressOn = (side: Side, crest: Crest, yaw: number): HandPose => {
  const { at, out } = barkAt(crest, offBy(yaw, side, HANDS), HANDS.steepest)
  const [from, surface] = [add(crest.middle, scale(crest.axis, dot(sub(at, crest.middle), crest.axis))), roundSurface(crest.axis, crest.radius)]
  const fingers = add(aheadOf(yaw), scale(rightOf(yaw), signOf(side) * HANDS.outward))
  const lying = laidOn(side, palmOn(side, sub(at, from), scale(out, -1), fingers), surface)
  return { ...lying, position: add(from, lying.position), fingers: closedOn(side, lying, surface) }
}

const firstTakes = (height: number): number => Math.min(FIRST.most, FIRST.least + FIRST.perMetre * height)
/** On one foot nobody gets further up than on tiptoe: the body rises when the other foot is on the trunk. */
const risesOnFeet = (height: number, seconds: number): number => {
  const [lands, tiptoe] = [firstTakes(height) / seconds, unsmooth((TIPTOE.height * TIPTOE.sure) / height)]
  return clamp((lands - tiptoe * RISE.to) / (1 - tiptoe), 0, RISE.to / 2)
}

export const startClimb = ({ from, to, yaw, wood }: ClimbPlan): Climb => {
  const crest = wood && crestAt(to, wood)
  const [height, way] = [to.y - from.y, normalize(vec3(to.x - from.x, 0, to.z - from.z))]
  const [facing, seconds] = [Math.max(0, dot(way, aheadOf(yaw))), SECONDS.least + height * SECONDS.perMetre]
  const spot = (side: Side): Vec3 => { const off = offBy(yaw, side, FEET); return crest ? barkAt(crest, off, FEET.steepest).at : add(to, off) }
  const grips = crest && height >= HANDS_FROM.height && facing > HANDS_FROM.facing ? { left: pressOn('left', crest, yaw), right: pressOn('right', crest, yaw) } : NO_GRIPS
  return {
    from, to, yaw, wood, seconds, crest, time: 0, over: scale(way, facing), rises: grips === NO_GRIPS ? risesOnFeet(height, seconds) : RISE.from,
    spots: { left: spot('left'), right: spot('right') }, grips,
  }
}

const heightOf = ({ from, to }: Climb): number => to.y - from.y
const shareOf = ({ time, seconds }: Climb): number => clamp01(time / seconds)
/** The other way round: how far along a smooth step is when it has made this much of its height. */
const unsmooth = (part: number): number => 0.5 - Math.sin(Math.asin(1 - 2 * clamp01(part)) / 3)
/** Metres that the body has gone up. */
const risen = (climb: Climb, share = shareOf(climb)): number => smoothstep(climb.rises, RISE.to, share) * heightOf(climb)
/** The body takes feet along that do not reach the ground any more, by this much. */
const pulledUp = (climb: Climb, share?: number): number => Math.max(0, risen(climb, share) - TIPTOE.height)
/** When the body has gone up by this much. */
const whenRisen = (climb: Climb, metres: number): number => lerp(climb.rises, RISE.to, unsmooth(metres / heightOf(climb)))

/** When a foot leaves the ground, when it begins to go up faster than the body, and when it carries. Shares of the time. */
interface Timing { readonly leaves: number; readonly goes: number; readonly lands: number }
const stepsUp = (climb: Climb): { readonly first: Timing; readonly second: Timing } => {
  const { seconds, grips } = climb
  const [takes, pushedOff] = [firstTakes(heightOf(climb)) / seconds, whenRisen(climb, TIPTOE.height)]
  const lands = grips === NO_GRIPS ? takes : Math.max(takes, whenRisen(climb, heightOf(climb) - FIRST.highest))
  const goes = lands - takes
  const follows = SECOND.lands - SECOND.seconds / seconds
  // Without hands on the trunk one foot carries until the other one does. A low trunk pulls no foot off the ground: that one has to go in time.
  const free = grips === NO_GRIPS ? Math.max(Math.min(pushedOff, follows), lands) : pushedOff
  return { first: { leaves: Math.min(goes, pushedOff), goes, lands }, second: { leaves: free, goes: Math.max(free, follows), lands: SECOND.lands } }
}

/** The place of the player: the body goes up in front of the trunk and then over it, so that it never touches the wood. */
export const placeDuring = (climb: Climb): Vec3 => {
  const { from, to } = climb
  const ahead = smoothstep(AHEAD.from, AHEAD.to, shareOf(climb))
  return vec3(lerp(from.x, to.x, ahead), from.y + risen(climb), lerp(from.z, to.z, ahead))
}

/** The head goes over the trunk, until the first foot carries the body: how far, and how far the back is bent, radians. */
export const leanDuring = (climb: Climb): { readonly by: Vec3; readonly bend: number } => {
  const [share, carried, height] = [shareOf(climb), stepsUp(climb).first.lands, heightOf(climb)]
  const of = ([low, high]: readonly [number, number]): number => lerp(low, high, smoothstep(LEAN.low, LEAN.high, height))
  const wanted = smoothstep(0, carried, share) * (1 - smoothstep(carried + LEAN.stays, 1, share))
  const room = Math.max(0, EYES + risen(climb) - height - LEAN.clear)
  const down = Math.max(0, softMin(of(LEAN.down) * wanted, room, LEAN.soft))
  const lean = down / of(LEAN.down)
  return { by: add(scale(climb.over, of(LEAN.ahead) * lean), scale(UP, -down)), bend: lerp(LEAN.upright, of(LEAN.bend), lean) }
}

/** How far the hands are on their way to the trunk, 0..1, or null if they are not needed any more. */
export const pressingDuring = (climb: Climb): number | null => {
  const above = EYES + risen(climb) + leanDuring(climb).by.y - heightOf(climb)
  // Before the body rises the head goes down, and the arms are long enough for the last time.
  const hasPushedOff = shareOf(climb) > Math.max(climb.rises, stepsUp(climb).first.goes + LEAN.stays) && above > HANDS.far
  return climb.grips === NO_GRIPS || hasPushedOff ? null : clamp01(climb.time / HANDS.seconds)
}

/** Level direction from the near side of the trunk to the far one, with a right angle to it. */
const beyond = ({ from, to }: Climb, { across }: Crest): Vec3 => scale(across, Math.sign(dot(sub(to, from), across)) || 1)
/** How far up a foot has to be to go over the trunk, metres. */
const clearance = ({ crest }: Climb, from: Vec3): number => (crest ? crest.middle.y + crest.radius * BOOT.over - from.y : 0)
/**
 * The side of the trunk that a foot comes from: the direction from there to the middle, and how far from it the ankle has to stay so
 * that the boot gets past the bark. A runner may have one foot behind the trunk already.
 */
const sideOf = (climb: Climb, crest: Crest, from: Vec3): { readonly toward: Vec3; readonly away: number } => {
  const over = beyond(climb, crest)
  const isBehind = dot(sub(from, crest.middle), over) > 0
  return { toward: scale(over, isBehind ? -1 : 1), away: crest.radius + BOOT.spare + (isBehind ? BOOT.heel : BOOT.tip) }
}
/** How far a foot has to go back for that. One that is high enough already goes on from where it is. */
const drawnBack = (climb: Climb, from: Vec3): Vec3 => {
  const { crest } = climb
  if (!crest || clearance(climb, from) <= 0) return NOWHERE
  const { toward, away } = sideOf(climb, crest, from)
  return scale(toward, -Math.max(0, dot(sub(from, crest.middle), toward) + away))
}

/** The part of the sole that is above the middle of the trunk does not go through the bark: the foot is lifted over it. */
const liftedOver = (climb: Climb, at: Vec3, yaw: number, s: number): Vec3 => {
  const { crest } = climb
  if (!crest) return at
  const [over, ahead, radius] = [beyond(climb, crest), aheadOf(yaw), crest.radius + lerp(...BOOT.room, s)]
  const lift = BOOT.sole.reduce((most, along) => {
    const from = sub(add(at, scale(ahead, along)), crest.middle)
    const [x, y] = [dot(from, over), dot(from, crest.up)]
    return y > 0 && Math.abs(x) < radius ? Math.max(most, Math.sqrt(radius * radius - x * x) - y) : most
  }, 0)
  return add(at, scale(crest.up, lift))
}

/** The way of a foot over the trunk, `s` of it done: up in front, then ahead, and down from above. */
interface Rise { readonly along: number; readonly height: number }
const curveAt = (s: number): readonly [number, number, number] => [3 * (1 - s) ** 2 * s, 3 * (1 - s) * s * s, s ** 3]
const upAt = ({ along, height }: Rise, s: number): number => { const [one, two, three] = curveAt(s); return along + (one * CURVE.up + two + three) * height + two * CURVE.above }
/** `past`: the share of the way ahead after which the foot has got past the hips. */
const aheadAt = (s: number, past: number): number => { const [one, two, three] = curveAt(s); return one * past + two * Math.max(CURVE.over, past) + three }
/** That share for a foot that comes from here, 0 for one that is ahead of the hips from the beginning. */
const pastHips = (climb: Climb, from: Vec3, to: Vec3): number => {
  const way = vec3(to.x - from.x, 0, to.z - from.z)
  return clamp01((dot(sub(climb.from, from), normalize(way)) + CURVE.ahead) / Math.max(1e-6, length(way)))
}
/** How much of its way a foot has made when it is up by so many metres. The last part leads down again. */
const whenUp = (rise: Rise, metres: number): number => {
  let [low, high] = [0, CURVE.highest] as [number, number]
  for (let i = 0; i < ROUNDS; i++) {
    const middle = (low + high) / 2
    if (upAt(rise, middle) < metres) low = middle
    else high = middle
  }
  return high
}

/**
 * Between `start` and `to`, seen from above. A foot stays in front of the trunk until it is high enough: by itself, or `pulled` up
 * by the body, whichever comes first. Shares of its way.
 */
const heldBack = (climb: Climb, from: Vec3, start: Vec3, to: Vec3, rise: Rise, s: number, pulled: number, past: number): Vec3 => {
  const free = lerp3(start, to, aheadAt(s, past))
  const { crest } = climb
  if (!crest) return free
  const { toward, away } = sideOf(climb, crest, from)
  const off = (at: Vec3): number => dot(sub(at, crest.middle), toward)
  const most = lerp(Math.max(-away, off(start)), off(to), smoothstep(Math.min(pulled, whenUp(rise, clearance(climb, from))), 1, s))
  return add(free, scale(toward, Math.min(0, most - off(free))))
}

/** A foot between ground and trunk. `share` of its way: 0 on the ground, 1 on the trunk. */
export interface Raised { readonly at: Vec3; readonly tilt: number; readonly share: number }
/** The way of a foot that stood at `from`, turned like this. */
export const raisedFoot = (climb: Climb, side: Side, isFirst: boolean, from: Vec3, yaw: number): Raised => {
  const { first, second } = stepsUp(climb)
  const [now, { leaves, goes, lands }] = [shareOf(climb), isFirst ? first : second]
  const pushing = TIPTOE.tilt * clamp01(risen(climb) / TIPTOE.height)
  if (now < leaves) return { at: from, tilt: pushing, share: 0 }
  const to = climb.spots[side]
  if (now >= lands) return { at: to, tilt: 0, share: 1 }
  const relaxed = smoothstep(leaves, leaves + TIPTOE.seconds / climb.seconds, now) * TIPTOE.relaxed
  const hanging = Math.min(pulledUp(climb) + relaxed, to.y - from.y)
  // The first knee is lifted while the body rises. The other foot has time until the body is up there.
  const share = isFirst ? CURVE.along : 0
  const rise: Rise = { along: pulledUp(climb) * share, height: to.y - from.y - pulledUp(climb, lands) * share }
  const s = smoothstep(goes, lands, now)
  const start = add(from, scale(drawnBack(climb, from), smoothstep(leaves, leaves + BOOT.seconds / climb.seconds, now)))
  const pulled = smoothstep(goes, lands, whenRisen(climb, clearance(climb, from) + TIPTOE.height))
  const level = heldBack(climb, from, start, to, { ...rise, along: 0 }, s, pulled, pastHips(climb, from, to))
  return {
    at: liftedOver(climb, { ...level, y: from.y + Math.max(hanging, upAt(rise, s)) }, yaw, s),
    tilt: lerp(Math.max(pushing, PITCH.hanging), PITCH.landing, smoothstep(PITCH.from, PITCH.to, s)), share: (now - leaves) / (lands - leaves),
  }
}
