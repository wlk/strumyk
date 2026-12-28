import { add, clamp, lerp, pulled, scale, smoothstep, sub, turnBetween, vec3, type Moving, type Vec3 } from '../core/math'
import { aheadOf } from './head'
import { leanOnSeat, NECK, SPINE } from './trunk'

/** A place to sit: all that somebody who sits down there follows from. */
export interface Seat {
  /** The feet of the player before. There they stand up again, whatever has become of the seat meanwhile. */
  readonly from: Vec3
  /** The point between the boots of somebody who sits: on the ground, or above it if they hang. */
  readonly boots: Vec3
  /** What carries them, right below the hips. */
  readonly top: Vec3
  /** Where the legs point, radians: away from the seat. */
  readonly yaw: number
  readonly hangs: boolean
  /** The loose thing that it is, or null for what stays where it is. */
  readonly item: number | null
}
/** How somebody sits, for whoever draws them: everything else follows from their feet and eyes. `share`: how far down they are, 0..1. */
export interface Seated { readonly yaw: number; readonly share: number; readonly hangs: boolean }

/** The joints of the hips are this far above what carries them, metres. Cloth and flesh give way a little. */
export const HIPS_ABOVE = 0.11
/**
 * How long it takes to sit down and to stand up, seconds, and how closely the body follows that, per second: it begins and ends softly, also
 * when somebody changes their mind halfway. Before anything else they turn around: so many seconds for every radian. Whoever stands up is
 * done when they are as good as upright: the way leads a little `beyond` that.
 */
const PACE = { down: 0.7, up: 0.45, follows: 9.5, perRadian: 0.12, beyond: 0.03 } as const
/** Closer to the end of the way than this somebody sits still: shares of it. */
const THERE = 0.0005
/** The boots find their place after this share of the way. Those that hang leave the ground only when the seat carries the body. */
const BOOTS = { there: 0.55, leave: 0.6 } as const
/** The hips go back first and then down, on a part of a circle around the knees: 0 would be a straight line. */
const ARC = 0.5
/** From the feet of somebody who stands up to the hips and to the level eyes, metres. */
const STANDING = { hips: NECK.standing - SPINE, eyes: NECK.standing + NECK.below } as const

/** What somebody on a seat holds stays in front of the body: no further aside than this, radians, however far they look around, from this share of the way down on. */
const HELD = { aside: 1, from: 0.5 } as const
/** Where the hands of a sitter hold things. `aside`: how far to the left of the legs they look, see `Aside`. */
export const aheadOnSeat = (seat: Seated, yaw: number, aside: number): number =>
  yaw + turnBetween(yaw, seat.yaw + clamp(aside, -HELD.aside, HELD.aside)) * smoothstep(0, HELD.from, seat.share)

/** Somebody on the way down to a seat, on it, or on the way up. */
export interface Sit {
  readonly seat: Seat
  /** Where the body should be by now, and where it is, now and one step ago: shares of the way down. */
  readonly goal: number
  readonly share: Moving
  readonly before: number
  /** Seconds until they lower themselves. */
  readonly wait: number
  readonly rises: boolean
}
export const rising = (sit: Sit): Sit => (sit.rises ? sit : { ...sit, rises: true })

/** `turn`: how far they have to turn around for it, radians. */
export const beginSitting = (seat: Seat, turn: number): Sit =>
  ({ seat, goal: 0, share: { at: 0, speed: 0 }, before: 0, wait: Math.abs(turn) * PACE.perRadian, rises: false })

/** A moment later. Null for somebody who stands again. */
export const goOnSitting = (sit: Sit, dt: number): Sit | null => {
  const wait = Math.max(0, sit.wait - dt)
  const goal = sit.rises ? Math.max(-PACE.beyond, sit.goal - dt / PACE.up) : wait > 0 ? 0 : Math.min(1, sit.goal + dt / PACE.down)
  const share = pulled(sit.share, goal, PACE.follows, dt)
  if (sit.rises && share.at <= 0) return null
  return { ...sit, goal, share: !sit.rises && share.at > 1 - THERE ? { at: 1, speed: 0 } : share, before: sit.share.at, wait }
}

/** The point between the boots. */
export const bootsDuring = ({ from, boots, hangs }: Seat, share: number): Vec3 => {
  const level = smoothstep(0, BOOTS.there, share)
  return vec3(lerp(from.x, boots.x, level), lerp(from.y, boots.y, hangs ? smoothstep(BOOTS.leave, 1, share) : level), lerp(from.z, boots.z, level))
}

const hipsDuring = ({ from, top, yaw }: Seat, share: number): Vec3 => {
  const [standing, back] = [add(from, scale(aheadOf(yaw), -NECK.behind)), lerp(share, Math.sin((share * Math.PI) / 2), ARC)]
  return vec3(lerp(standing.x, top.x, back), lerp(from.y + STANDING.hips, top.y + HIPS_ABOVE, share), lerp(standing.z, top.z, back))
}

/** The eyes with the head held level: above the hips, and ahead of them as far as the back leans. */
export const eyesDuring = (seat: Seat, share: number): Vec3 => {
  const [lean, ahead] = [leanOnSeat(share), aheadOf(seat.yaw)]
  return add(hipsDuring(seat, share), add(scale(ahead, Math.sin(lean) * SPINE + NECK.behind), vec3(0, Math.cos(lean) * SPINE + NECK.below, 0)))
}
/** How far the eyes are from where they would be if their owner stood where the boots are. */
export const headDuring = (seat: Seat, share: number): Vec3 => {
  const { x, y, z } = sub(eyesDuring(seat, share), bootsDuring(seat, share))
  return vec3(x, y - STANDING.eyes, z)
}
