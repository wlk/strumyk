import type { Look, Voice } from '../../config/fauna'
import { clamp01, countBelow, dot, lerp, lerp3, normalize, scale, sub, turnBetween, vec3, type Vec3 } from '../../core/math'
import type { Individual } from './individual'

/** Ways to get from one place to another, and to stay at one. */
export type Gait = 'walk' | 'trot' | 'run' | 'hop' | 'climb' | 'fly' | 'glide' | 'swim'
/**
 * `watch`: the head up and turned to the player. `feed`: the head over the rim of the feeder. `sniff`: the nose at the ground. `dig`: the front paws
 * throw soil behind. `root`: the snout turns the ground over. `groom`: sitting, with the paws at the face. `drink`: the mouth at the water.
 */
export type Rest = 'stand' | 'watch' | 'graze' | 'feed' | 'sniff' | 'dig' | 'root' | 'drink' | 'groom' | 'sit' | 'cling' | 'perch' | 'peck' | 'float'

export const UP = vec3(0, 1, 0)

export interface Waypoint { readonly at: Vec3; /** Away from what the feet stand on: the sky, or straight out of a trunk. */ readonly up: Vec3 }

export interface Move {
  readonly type: 'move'
  readonly points: readonly Waypoint[]
  /** Metres from the first point to each of them. */
  readonly lengths: readonly number[]
  readonly gait: Gait
  /** Metres per second. */
  readonly speed: number
  /** The most that its bends allow at each of the points, metres per second. Only for those who go on feet. */
  readonly limits?: readonly number[]
  readonly voice?: Voice
  /** Follows a scent, with the nose at the ground. */
  readonly tracks?: true
}
export interface Stay {
  readonly type: 'stay'
  readonly seconds: number
  readonly rest: Rest
  readonly voice?: Voice
}
export type Leg = Move | Stay

/**
 * What feet hold in a bend, sideways, metres per second in a second, and how hard somebody brakes before one. A hunted hare turns harder than
 * this, everybody else saves their strength. A way is made of short straight pieces, so its bends are measured `over` some metres to both sides.
 */
const BENDS = {
  brakes: 5,
  gaits: { walk: { holds: 1, over: 0.35 }, hop: { holds: 3, over: 0.7 }, trot: { holds: 2.7, over: 0.7 }, run: { holds: 6, over: 0.7 } } as Partial<Record<Gait, Bend>>,
} as const
interface Bend { readonly holds: number; readonly over: number }

/** How fast one may be at every point of a way, so that no bend throws one off it. */
const limitsOn = (points: readonly Waypoint[], lengths: readonly number[], { holds, over }: Bend): readonly number[] => {
  const last = points.length - 1
  const limits = points.map(({ at }, n) => {
    let [from, to] = [n, n]
    while (from > 0 && lengths[n]! - lengths[from]! < over) from--
    while (to < last && lengths[to]! - lengths[n]! < over) to++
    const [back, on] = [points[from]!.at, points[to]!.at]
    const turn = from === n || to === n ? 0 : Math.abs(turnBetween(Math.atan2(at.z - back.z, at.x - back.x), Math.atan2(on.z - at.z, on.x - at.x)))
    // Between the middles of both pieces the direction changes by `turn`.
    return turn < 1e-4 ? Infinity : Math.sqrt((holds * (lengths[to]! - lengths[from]!)) / 2 / turn)
  })
  for (let n = last - 1; n >= 0; n--) limits[n] = Math.min(limits[n]!, Math.sqrt(limits[n + 1]! ** 2 + 2 * BENDS.brakes * (lengths[n + 1]! - lengths[n]!)))
  return limits
}

export const move = (points: readonly Waypoint[], gait: Gait, speed: number, voice?: Voice): Move => {
  let sum = 0
  const lengths = points.map(({ at }, n) => (sum += n === 0 ? 0 : Math.hypot(at.x - points[n - 1]!.at.x, at.y - points[n - 1]!.at.y, at.z - points[n - 1]!.at.z)))
  const bend = BENDS.gaits[gait]
  return { type: 'move', points, lengths, gait, speed, ...(bend && { limits: limitsOn(points, lengths, bend) }), ...(voice && { voice }) }
}
export const stay = (rest: Rest, seconds: number, voice?: Voice): Stay => ({ type: 'stay', rest, seconds, ...(voice && { voice }) })
/** The same way with the nose at the ground. */
export const tracking = (leg: Move): Move => ({ ...leg, tracks: true })

export const lengthOf = ({ lengths }: Move): number => lengths.at(-1) ?? 0

/** Up or down a slope legs take shorter steps: the share of the speed that would be lost on a wall. Who flees does not care much. */
const LOST_ON_SLOPES: Partial<Record<Gait, number>> = { walk: 0.85, hop: 0.7, trot: 0.7, run: 0.35 }

/** Seconds on one piece of a way, up to its point `n`. */
const secondsTo = ({ points, lengths, limits, speed, gait }: Move, n: number): number => {
  const length = lengths[n]! - lengths[n - 1]!
  if (length < 1e-6) return 0
  const usual = speed * (1 - ((LOST_ON_SLOPES[gait] ?? 0) * Math.abs(points[n]!.at.y - points[n - 1]!.at.y)) / length)
  return length / (limits ? Math.min(usual, (limits[n]! + limits[n - 1]!) / 2) : usual)
}
/** About how long all of this takes, seconds. */
export const secondsOf = (legs: readonly Leg[]): number =>
  legs.reduce((sum, leg) => (leg.type === 'stay' ? sum + leg.seconds : leg.points.reduce((all, _, n) => (n === 0 ? all : all + secondsTo(leg, n)), sum)), 0)

/** About how long it takes until so many metres are done, seconds. */
export const secondsUntil = (legs: readonly Leg[], metres: number): number => {
  let [seconds, left] = [0, metres]
  for (const leg of legs) {
    if (left <= 0) return seconds
    if (leg.type === 'stay') {
      seconds += leg.seconds
      continue
    }
    for (let n = 1; n < leg.points.length && left > 0; n++) {
      seconds += secondsTo(leg, n)
      left -= leg.lengths[n]! - leg.lengths[n - 1]!
    }
  }
  return seconds
}

interface Spot { readonly at: Vec3; readonly up: Vec3; readonly forward: Vec3 }

/** Between which two points of a way a place is, and what part of the way from one to the other. Null where there is none. */
const pieceAt = ({ points, lengths }: Move, distance: number): readonly [n: number, t: number] | null => {
  if (points.length < 2) return null
  const n = Math.min(points.length - 1, Math.max(1, countBelow(lengths, distance)))
  const [from, to] = [lengths[n - 1]!, lengths[n]!]
  return to - from < 1e-6 ? null : [n, clamp01((distance - from) / (to - from))]
}

const spotOn = (leg: Move, distance: number): Spot | null => {
  const found = pieceAt(leg, distance)
  if (!found) return null
  const [n, t] = found
  const [a, b] = [leg.points[n - 1]!, leg.points[n]!]
  return { at: lerp3(a.at, b.at, t), up: normalize(lerp3(a.up, b.up, t)), forward: normalize(sub(b.at, a.at)) }
}

const limitAt = (leg: Move, distance: number): number => {
  const found = leg.limits && pieceAt(leg, distance)
  if (!found) return Infinity
  const [n, t] = found
  const [from, to] = [leg.limits[n - 1]!, leg.limits[n]!]
  return from === to ? from : lerp(from, to, t)
}

/** One animal on its way. Replaced at every step, never changed. */
export interface Animal {
  readonly id: number
  readonly look: Look
  readonly scale: number
  /** What it is like, compared to others of its kind. */
  readonly self: Individual
  /** Faster or slower than usual, in parts of the speed. */
  readonly pace: number
  readonly position: Vec3
  /** Where it was one step ago, for smooth pictures in between. */
  readonly before: Vec3
  readonly forward: Vec3
  readonly up: Vec3
  readonly action: Gait | Rest
  /** On its way with the nose at the ground. */
  readonly tracks: boolean
  /** Metres per second, and metres since it came. */
  readonly speed: number
  readonly travelled: number
  readonly legs: readonly Leg[]
  /** Metres or seconds of the first leg that are done. */
  readonly progress: number
}

/** Metres per second gained or lost within a second. */
const RESPONSE = 5
/** Nobody stops moving before the very end of the way, m/s. */
const CREEP = 0.12
/** In the air there is no slowing down from far away. */
const AIRBORNE: ReadonlySet<Gait> = new Set(['fly', 'glide'])
/** On level feet: a bird that lands does not go on pointing at the ground. */
const upright = (forward: Vec3, up: Vec3): Vec3 => {
  const flat = [forward, UP, vec3(1, 0, 0)].map((v) => sub(v, scale(up, dot(v, up)))).find((v) => Math.hypot(v.x, v.y, v.z) > 0.05)!
  return normalize(flat)
}

export interface Newcomer extends Pick<Animal, 'id' | 'look' | 'scale' | 'self' | 'legs'> { readonly pace?: number }

export const setOut = ({ legs, pace = 1, ...who }: Newcomer): Animal => {
  const first = legs.find((leg): leg is Move => leg.type === 'move')!
  const { at, up, forward } = spotOn(first, 0)!
  // Who begins with a rest stands still from the first picture on, where its way begins.
  const [now] = legs
  const [action, speed] = now?.type === 'stay' ? [now.rest, 0] as const : [first.gait, first.speed * pace] as const
  return { ...who, pace, position: at, before: at, forward: upright(forward, up), up, action, tracks: false, speed, travelled: 0, legs, progress: 0 }
}

/** Go on for a moment. An animal without legs has reached the end of its way and waits there. */
export const advance = (animal: Animal, dt: number): Animal => {
  const [leg, ...rest] = animal.legs
  if (!leg) return { ...animal, before: animal.position, speed: 0 }
  if (leg.type === 'stay') {
    const progress = animal.progress + dt
    const now = { ...animal, before: animal.position, forward: upright(animal.forward, animal.up), action: leg.rest, tracks: false, speed: 0, progress }
    return progress < leg.seconds ? now : { ...now, legs: rest, progress: 0 }
  }
  const [length, stops] = [lengthOf(leg), rest[0]?.type === 'stay' && !AIRBORNE.has(leg.gait)]
  const usual = Math.min(leg.speed * animal.pace * (1 - (LOST_ON_SLOPES[leg.gait] ?? 0) * Math.abs(animal.forward.y)), limitAt(leg, animal.progress))
  const wanted = stops ? Math.min(usual, Math.sqrt(2 * RESPONSE * Math.max(0, length - animal.progress)) + CREEP) : usual
  const speed = animal.speed + Math.max(-RESPONSE * 3 * dt, Math.min(RESPONSE * dt, wanted - animal.speed))
  const step = Math.min(speed * dt, length - animal.progress)
  const spot = spotOn(leg, animal.progress + step)
  const isDone = animal.progress + step >= length - 1e-4
  return {
    ...animal, before: animal.position, action: leg.gait, tracks: leg.tracks === true, speed, travelled: animal.travelled + step,
    ...(spot && { position: spot.at, up: spot.up, forward: spot.forward }), ...(isDone ? { legs: rest, progress: 0 } : { progress: animal.progress + step }),
  }
}

/** It stands still for a moment, and goes on afterwards as if nothing had been. */
export const pausing = (animal: Animal): Animal => ({ ...animal, before: animal.position, action: 'stand', tracks: false, speed: 0 })

/** It stops feeding before its time if it was going to look at the player next. */
export const lookUp = (animal: Animal): Animal => {
  const [now, next] = animal.legs
  return now?.type === 'stay' && now.rest !== 'watch' && next?.type === 'stay' && next.rest === 'watch' ? { ...animal, legs: animal.legs.slice(1), progress: 0 } : animal
}

/** The rest of the way it came, back to where it started. */
export const turnBack = ({ legs: [leg], progress, position, up }: Animal, gait: Gait, speed: number): Move | null => {
  if (leg?.type !== 'move') return null
  const done = leg.points.slice(0, countBelow(leg.lengths, progress))
  return done.length < 2 ? null : move([{ at: position, up }, ...done.toReversed()], gait, speed)
}

/** What is left of its way, from where it is now. */
export const restOfWay = ({ legs, progress, position, up }: Animal): readonly Leg[] => {
  const [leg, ...others] = legs
  if (!leg) return []
  if (leg.type === 'stay') return [stay(leg.rest, leg.seconds - progress), ...others]
  const left = leg.points.slice(countBelow(leg.lengths, progress))
  if (left.length === 0) return others
  const on = move([{ at: position, up }, ...left], leg.gait, leg.speed)
  return [leg.tracks ? tracking(on) : on, ...others]
}

/** It stands still with its head up for so many seconds, and goes on from there. Who does that already looks on, and not once more. */
export const watching = (animal: Animal, seconds: number): Animal => {
  const left = restOfWay(animal)
  const isWatching = left[0]?.type === 'stay' && left[0].rest === 'watch'
  return { ...animal, legs: [stay('watch', seconds), ...(isWatching ? left.slice(1) : left)], progress: 0 }
}
