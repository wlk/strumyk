import type { AnimalKind, Voice } from '../../config/fauna'
import { levelDistance, turnBetween, vec3 } from '../../core/math'
import { between, type Random } from '../../core/random'
import type { Habitat } from './habitat'
import { move, stay, UP, type Gait, type Leg, type Rest, type Waypoint } from './route'
import { isInSight } from './sight'
import { choosiness, nearness } from './trust'
import { ahead, canSee, type Watcher } from './watcher'

/** What a plan can ask about the moment in which it is made. */
export interface Scene {
  readonly habitat: Habitat
  readonly watcher: Watcher
  readonly random: Random
  /** Whether the stream is frozen over. */
  readonly isFrozen: boolean
}

export interface Place { readonly x: number; readonly z: number }
export type Range = readonly [from: number, to: number]
type Pace = readonly [gait: Gait, speed: number]

/** How somebody moves about on the ground. Lengths in metres, times in seconds. */
export interface Walker {
  /** Half of its width, and some air. */
  readonly room: number
  /** Deepest water it walks through; swimmers need at least this much. */
  readonly depth: number
  readonly swims?: boolean
  /** Steepest way, rise per run. */
  readonly steep: number
  /** Where it is steeper than this it goes slantwise, rise per run. */
  readonly easy: number
  /** It never plans to come closer to the player than this. */
  readonly shy: number
  /** How far from the player it crosses the view. */
  readonly focus: Range
  readonly slow: Pace
  readonly quick: Pace
  readonly flight: Pace
  readonly stops: Range
  readonly seconds: Range
  readonly rest: readonly Rest[]
}

export type Runner = Extract<AnimalKind, 'squirrel' | 'roeDeer' | 'wildBoar' | 'fox' | 'hare' | 'hedgehog' | 'blackbird' | 'mallards'>

export const WALKERS: Readonly<Record<Runner, Walker>> = {
  squirrel: { room: 0.12, depth: 0.01, steep: 1.1, easy: 0.5, shy: 2.5, focus: [5, 13], slow: ['hop', 1.7], quick: ['run', 3], flight: ['run', 4.2], stops: [2, 4], seconds: [1.5, 5], rest: ['sit', 'graze', 'sit'] },
  roeDeer: { room: 0.42, depth: 0.4, steep: 0.75, easy: 0.3, shy: 11, focus: [14, 25], slow: ['walk', 1.05], quick: ['trot', 3], flight: ['run', 8.5], stops: [2, 4], seconds: [5, 13], rest: ['graze', 'stand', 'graze'] },
  wildBoar: { room: 0.5, depth: 0.45, steep: 0.7, easy: 0.3, shy: 12, focus: [15, 26], slow: ['walk', 0.95], quick: ['trot', 2.6], flight: ['run', 6.5], stops: [2, 4], seconds: [6, 14], rest: ['graze', 'graze', 'stand'] },
  fox: { room: 0.25, depth: 0.12, steep: 0.9, easy: 0.38, shy: 9, focus: [12, 21], slow: ['walk', 1.1], quick: ['trot', 2.7], flight: ['run', 8], stops: [1, 3], seconds: [2, 5], rest: ['stand', 'graze'] },
  hare: { room: 0.2, depth: 0.02, steep: 0.9, easy: 0.38, shy: 7, focus: [10, 18], slow: ['hop', 1.1], quick: ['run', 4.5], flight: ['run', 10], stops: [2, 4], seconds: [3, 8], rest: ['graze', 'sit', 'stand'] },
  hedgehog: { room: 0.16, depth: 0.01, steep: 0.5, easy: 0.2, shy: 3, focus: [16, 24], slow: ['walk', 0.2], quick: ['walk', 0.32], flight: ['walk', 0.32], stops: [4, 7], seconds: [3, 9], rest: ['graze', 'stand'] },
  blackbird: { room: 0.1, depth: 0.015, steep: 0.6, easy: 0.35, shy: 3.5, focus: [5, 13], slow: ['hop', 0.9], quick: ['hop', 1.4], flight: ['hop', 1.6], stops: [3, 6], seconds: [1, 3.5], rest: ['peck', 'perch'] },
  mallards: { room: 0.3, depth: 0.12, swims: true, steep: 9, easy: 9, shy: 6, focus: [9, 34], slow: ['swim', 0.38], quick: ['swim', 0.6], flight: ['swim', 1.1], stops: [2, 4], seconds: [4, 12], rest: ['float'] },
}

/** Ways are looked for step by step, metres, turning as little as possible, radians. */
export const STEP = 0.8
const TURNS = [0, 0.35, -0.35, 0.7, -0.7, 1.1, -1.1, 1.6, -1.6] as const
/**
 * What makes a step on a steep slope worse, in radians of a turn that would be as bad: every metre per metre above what is easy, and a part of
 * the turn from the step before. Without the second they would go up in a zigzag.
 */
const WEIGHTS = { steep: 7, bend: 0.3 } as const

export const toward = (from: Place, to: Place): number => Math.atan2(to.z - from.z, to.x - from.x)
/** The direction in which the player looks, as an angle from +x to +z. */
export const sightLine = ({ yaw }: Watcher): number => Math.atan2(-Math.cos(yaw), -Math.sin(yaw))
export const aside = ({ x, z }: Place, angle: number, distance: number): Place => ({ x: x + Math.cos(angle) * distance, z: z + Math.sin(angle) * distance })

export const isPassable = ({ habitat, watcher }: Scene, walker: Walker, at: Place): boolean => {
  if (levelDistance(watcher, at) < walker.shy * nearness(watcher) || !habitat.isFree(at.x, at.z, walker.room)) return false
  const depth = habitat.depthAt(at.x, at.z)
  return walker.swims ? depth >= walker.depth : depth <= walker.depth
}

/** The next step of a way: `course` is the direction of the one before. */
const nextStep = (scene: Scene, walker: Walker, here: Place, wanted: number, course: number): { readonly there: Place; readonly course: number } | null => {
  const { habitat } = scene
  const height = habitat.heightAt(here.x, here.z)
  let best = null
  let least = Infinity
  for (const turn of TURNS) {
    // The others turn even further.
    if (Math.abs(turn) >= least) break
    const there = aside(here, wanted + turn, STEP)
    const rise = walker.swims ? 0 : Math.abs(habitat.heightAt(there.x, there.z) - height) / STEP
    const cost = Math.abs(turn) + WEIGHTS.steep * Math.max(0, rise - walker.easy) + WEIGHTS.bend * Math.abs(turnBetween(course, wanted + turn))
    // Whether something is in the way takes longest to find out. The edge of a cliff may be narrower than a step.
    if (rise > walker.steep || cost >= least || habitat.isWall((here.x + there.x) / 2, (here.z + there.z) / 2) || !isPassable(scene, walker, there)) continue
    best = { there, course: wanted + turn }
    least = cost
  }
  return best
}

/** A way around trunks, rocks, deep water and steep banks. It ends early where nothing leads on. */
export const findWay = (scene: Scene, walker: Walker, from: Place, heading: (at: Place) => number, metres: number, isDone: (at: Place) => boolean = () => false): readonly Place[] => {
  const way: Place[] = [from]
  let course = heading(from)
  for (let n = 0; n < metres / STEP; n++) {
    const here = way.at(-1)!
    if (isDone(here)) break
    const next = nextStep(scene, walker, here, heading(here), course)
    if (!next) break
    way.push(next.there)
    course = next.course
  }
  return way
}

/** A straight way that bends a little to both sides. */
export const wandering = (heading: number, random: Random, much = 0.35): ((at: Place) => number) => {
  const [a, b] = [random() * 6.28, random() * 6.28]
  return ({ x, z }) => heading + much * (Math.sin(x * 0.21 + a) + Math.sin(z * 0.27 + b)) * 0.7
}

/** Cut the corners, twice: animals do not turn on the spot. */
const smooth = (way: readonly Place[], rounds = 2): readonly Place[] => {
  if (rounds === 0 || way.length < 3) return way
  const cut = way.slice(1).flatMap((b, n) => {
    const a = way[n]!
    return [{ x: a.x * 0.75 + b.x * 0.25, z: a.z * 0.75 + b.z * 0.25 }, { x: a.x * 0.25 + b.x * 0.75, z: a.z * 0.25 + b.z * 0.75 }]
  })
  return smooth([way[0]!, ...cut, way.at(-1)!], rounds - 1)
}

export const onGround = ({ habitat }: Scene, walker: Walker, way: readonly Place[]): readonly Waypoint[] => {
  const spots = smooth(way)
  const heights = spots.map(({ x, z }) => (walker.swims ? habitat.levelAt(x, z) : habitat.heightAt(x, z)))
  // The back stays calmer than the ground below the feet.
  return spots.map(({ x, z }, n) => ({ at: vec3(x, (heights[Math.max(0, n - 1)]! + heights[n]! * 2 + heights[Math.min(spots.length - 1, n + 1)]!) / 4, z), up: UP }))
}

/** Parts of a way, cut after so many metres. */
export const cutWay = (points: readonly Waypoint[], cuts: readonly number[]): readonly (readonly Waypoint[])[] => {
  const { lengths } = move(points, 'walk', 1)
  const ends = [...cuts.toSorted((a, b) => a - b).map((cut) => lengths.findIndex((length) => length >= cut)).filter((n) => n > 0), points.length - 1]
  return ends.map((end, n) => points.slice(n === 0 ? 0 : ends[n - 1]!, end + 1)).filter((part) => part.length > 1)
}

/** Seconds between the decision to come and being seen: a walking player is further on by then. */
const LEAD = 7
const LONGEST = 48
/** Shorter ways are not worth coming, metres. */
const SHORTEST = 9

export interface Crossing { readonly points: readonly Waypoint[]; /** Metres to the middle of the view. */ readonly toFocus: number }

/** The middle of a way across the view: `bearing` is the direction in which the player sees it. */
const middleOfView = (scene: Scene, walker: Walker, side: number): { readonly bearing: number; readonly focus: Place } | null => {
  const { watcher, random } = scene
  const looks = choosiness(watcher)
  for (let n = 0; n < looks; n++) {
    const bearing = sightLine(watcher) + side * between(random, -0.15, 0.45)
    const focus = aside(ahead(watcher, LEAD), bearing, between(random, ...walker.focus) * nearness(watcher))
    if (isPassable(scene, walker, focus) && (looks === 1 || isInSight(scene, focus))) return { bearing, focus }
  }
  return null
}

/** From somewhere out of sight across the view of the player. */
export const crossView = (scene: Scene, walker: Walker): Crossing | null => {
  const { watcher, random } = scene
  const side = random() < 0.5 ? -1 : 1
  const middle = middleOfView(scene, walker, side)
  if (!middle) return null
  const { bearing, focus } = middle
  const heading = bearing - side * (Math.PI / 2) + between(random, -0.45, 0.45)
  const back = findWay(scene, walker, focus, wandering(heading + Math.PI, random), LONGEST, (at) => !canSee(watcher, at))
  if (canSee(watcher, back.at(-1)!)) return null
  const on = findWay(scene, walker, focus, wandering(heading, random), LONGEST)
  if (on.length * STEP < SHORTEST) return null
  const points = onGround(scene, walker, [...back.toReversed(), ...on.slice(1)])
  return { points, toFocus: (back.length - 1) * STEP }
}

/** A break, so many metres after the middle of the view. */
export interface Stop { readonly after: number; readonly rest: Rest; readonly seconds: number; readonly voice?: Voice | undefined }

/** Hurry into view, stop now and then, walk on. `behind` is the place in the file: metres after the first one. */
export const strollAcross = ({ points, toFocus }: Crossing, walker: Walker, stops: readonly Stop[], behind: number): readonly Leg[] => {
  const slowFrom = Math.max(1.5, toFocus - 7)
  const cuts = [slowFrom, ...stops.map(({ after }) => toFocus + after - behind).filter((at) => at > slowFrom + 1)]
  const kept = stops.slice(stops.length - (cuts.length - 1))
  return cutWay(points, cuts).flatMap((part, n): readonly Leg[] => {
    const stop = n === 0 ? undefined : kept[n - 1]
    return [move(part, ...(n === 0 ? walker.quick : walker.slow)), ...(stop ? [stay(stop.rest, stop.seconds, stop.voice)] : [])]
  })
}

/** Directions tried one after the other to get away, radians. */
const ESCAPES = [0, 0.6, -0.6, 1.2, -1.2] as const
const FAR_ENOUGH = 30

/** Away from the player, as far as the forest allows. */
export const runAway = (scene: Scene, walker: Walker, from: Place, pace: Pace): Leg | null => {
  // Somebody surprised closer than it likes must still be able to leave, by the shortest way.
  const bold = { ...walker, shy: 0, room: walker.room * 0.6, easy: walker.steep }
  const away = toward(scene.watcher, from)
  let best: readonly Place[] = []
  for (const turn of ESCAPES) {
    const way = findWay(scene, bold, from, () => away + turn, LONGEST)
    if (way.length > best.length) best = way
    if (best.length * STEP > FAR_ENOUGH) break
  }
  return best.length < 3 ? null : move(onGround(scene, bold, best), ...pace)
}
