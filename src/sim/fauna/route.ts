import type { Look, Voice } from '../../config/fauna'
import { clamp01, countBelow, dot, lerp3, normalize, scale, sub, vec3, type Vec3 } from '../../core/math'
import type { Individual } from './individual'

/** Ways to get from one place to another, and to stay at one. */
export type Gait = 'walk' | 'trot' | 'run' | 'hop' | 'climb' | 'fly' | 'glide' | 'swim'
/** `watch`: the head up and turned to the player. `feed`: the head over the rim of the feeder. */
export type Rest = 'stand' | 'watch' | 'graze' | 'feed' | 'sit' | 'cling' | 'perch' | 'peck' | 'float'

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
  readonly voice?: Voice
}
export interface Stay {
  readonly type: 'stay'
  readonly seconds: number
  readonly rest: Rest
  readonly voice?: Voice
}
export type Leg = Move | Stay

export const move = (points: readonly Waypoint[], gait: Gait, speed: number, voice?: Voice): Move => {
  let sum = 0
  const lengths = points.map(({ at }, n) => (sum += n === 0 ? 0 : Math.hypot(at.x - points[n - 1]!.at.x, at.y - points[n - 1]!.at.y, at.z - points[n - 1]!.at.z)))
  return { type: 'move', points, lengths, gait, speed, ...(voice && { voice }) }
}
export const stay = (rest: Rest, seconds: number, voice?: Voice): Stay => ({ type: 'stay', rest, seconds, ...(voice && { voice }) })

export const lengthOf = ({ lengths }: Move): number => lengths.at(-1) ?? 0

interface Spot { readonly at: Vec3; readonly up: Vec3; readonly forward: Vec3 }

const spotOn = ({ points, lengths }: Move, distance: number): Spot | null => {
  if (points.length < 2) return null
  const n = Math.min(points.length - 1, Math.max(1, countBelow(lengths, distance)))
  const [a, b, from, to] = [points[n - 1]!, points[n]!, lengths[n - 1]!, lengths[n]!]
  if (to - from < 1e-6) return null
  const t = clamp01((distance - from) / (to - from))
  return { at: lerp3(a.at, b.at, t), up: normalize(lerp3(a.up, b.up, t)), forward: normalize(sub(b.at, a.at)) }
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
/** Up or down a slope legs take shorter steps: the share of the speed that would be lost on a wall. Who flees does not care much. */
const LOST_ON_SLOPES: Partial<Record<Gait, number>> = { walk: 0.85, hop: 0.7, trot: 0.7, run: 0.35 }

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
  return { ...who, pace, position: at, before: at, forward: upright(forward, up), up, action, speed, travelled: 0, legs, progress: 0 }
}

/** Go on for a moment. An animal without legs has reached the end of its way and waits there. */
export const advance = (animal: Animal, dt: number): Animal => {
  const [leg, ...rest] = animal.legs
  if (!leg) return { ...animal, before: animal.position, speed: 0 }
  if (leg.type === 'stay') {
    const progress = animal.progress + dt
    const now = { ...animal, before: animal.position, forward: upright(animal.forward, animal.up), action: leg.rest, speed: 0, progress }
    return progress < leg.seconds ? now : { ...now, legs: rest, progress: 0 }
  }
  const [length, stops] = [lengthOf(leg), rest[0]?.type === 'stay' && !AIRBORNE.has(leg.gait)]
  const usual = leg.speed * animal.pace * (1 - (LOST_ON_SLOPES[leg.gait] ?? 0) * Math.abs(animal.forward.y))
  const wanted = stops ? Math.min(usual, Math.sqrt(2 * RESPONSE * Math.max(0, length - animal.progress)) + CREEP) : usual
  const speed = animal.speed + Math.max(-RESPONSE * 3 * dt, Math.min(RESPONSE * dt, wanted - animal.speed))
  const step = Math.min(speed * dt, length - animal.progress)
  const spot = spotOn(leg, animal.progress + step)
  const isDone = animal.progress + step >= length - 1e-4
  return {
    ...animal, before: animal.position, action: leg.gait, speed, travelled: animal.travelled + step,
    ...(spot && { position: spot.at, up: spot.up, forward: spot.forward }), ...(isDone ? { legs: rest, progress: 0 } : { progress: animal.progress + step }),
  }
}

/** It stops feeding before its time if it was going to look up next. */
export const lookUp = (animal: Animal): Animal => {
  const [now, next] = animal.legs
  return now?.type === 'stay' && now.rest === 'graze' && next?.type === 'stay' && next.rest === 'watch' ? { ...animal, legs: animal.legs.slice(1), progress: 0 } : animal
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
  return left.length === 0 ? others : [move([{ at: position, up }, ...left], leg.gait, leg.speed), ...others]
}

/** It stands still with its head up for so many seconds, and goes on from there. Who does that already looks on, and not once more. */
export const watching = (animal: Animal, seconds: number): Animal => {
  const left = restOfWay(animal)
  const isWatching = left[0]?.type === 'stay' && left[0].rest === 'watch'
  return { ...animal, legs: [stay('watch', seconds), ...(isWatching ? left.slice(1) : left)], progress: 0 }
}
