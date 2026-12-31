import type { AnimalKind } from '../../config/fauna'
import { clamp, lerp, levelDistance, turnBetween, vec3 } from '../../core/math'
import { between, type Random } from '../../core/random'
import type { Habitat, Thing } from './habitat'
import { move, UP, type Gait, type Waypoint } from './route'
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
  /** Others stand there: it goes around them. */
  readonly avoids?: readonly Thing[]
}

export type Runner = Extract<AnimalKind, 'squirrel' | 'roeDeer' | 'wildBoar' | 'fox' | 'hare' | 'hedgehog' | 'blackbird' | 'mallards'>

/**
 * Speeds in metres per second, as fast as the animals really are: `docs/design/animals.md` has the numbers and where they are from. Nobody
 * flees from somebody on foot at the top speed that is told of it: about half of that is enough.
 */
export const WALKERS: Readonly<Record<Runner, Walker>> = {
  squirrel: { room: 0.12, depth: 0.01, steep: 1.1, easy: 0.5, shy: 2.5, focus: [5, 13], slow: ['hop', 0.8], quick: ['run', 2.2], flight: ['run', 4] },
  roeDeer: { room: 0.42, depth: 0.4, steep: 0.75, easy: 0.3, shy: 11, focus: [14, 25], slow: ['walk', 0.95], quick: ['trot', 2.7], flight: ['run', 7.5] },
  wildBoar: { room: 0.5, depth: 0.45, steep: 0.7, easy: 0.3, shy: 12, focus: [15, 26], slow: ['walk', 0.75], quick: ['trot', 2.2], flight: ['run', 5.8] },
  fox: { room: 0.25, depth: 0.12, steep: 0.9, easy: 0.38, shy: 9, focus: [12, 21], slow: ['walk', 0.9], quick: ['trot', 2], flight: ['run', 6] },
  hare: { room: 0.2, depth: 0.02, steep: 0.9, easy: 0.38, shy: 7, focus: [10, 18], slow: ['hop', 0.6], quick: ['hop', 1.9], flight: ['run', 7] },
  hedgehog: { room: 0.16, depth: 0.01, steep: 0.5, easy: 0.2, shy: 3, focus: [16, 24], slow: ['walk', 0.12], quick: ['walk', 0.35], flight: ['walk', 0.6] },
  blackbird: { room: 0.1, depth: 0.015, steep: 0.6, easy: 0.35, shy: 3.5, focus: [5, 13], slow: ['hop', 0.9], quick: ['hop', 1.3], flight: ['hop', 1.6] },
  mallards: { room: 0.3, depth: 0.12, swims: true, steep: 9, easy: 9, shy: 6, focus: [9, 34], slow: ['swim', 0.3], quick: ['swim', 0.5], flight: ['swim', 0.6] },
}

/** Ways are looked for step by step, metres, turning as little as possible, radians. */
export const STEP = 0.8
const TURNS = [0, 0.35, -0.35, 0.7, -0.7, 1.1, -1.1, 1.6, -1.6] as const
/** Back to where it wants to go nobody turns further than this from one step to the next, radians: legs make a bend and no corner. */
const MOST_TURN = 0.65
/**
 * What makes a step on a steep slope worse, in radians of a turn that would be as bad: every metre per metre above what is easy, and a part of
 * the turn from the step before. Without the second they would go up in a zigzag. Nobody gets wet feet who can go around the water.
 */
const WEIGHTS = { steep: 7, bend: 0.3, wet: 0.3 } as const
/**
 * They see what is in the way so many metres ahead, and it is as bad as a turn by so many radians: so they pass a trunk in a wide bend that begins
 * long before it, and do not bump into it and turn there.
 */
const SEES = [[1.7, 0.45], [2.8, 0.25]] as const
/**
 * A way that was found step by step is pulled tight like a rubber band around whatever is in the way: so many times every place moves by this share to
 * the middle of its neighbours, if it is further from it than this, metres.
 */
const BAND = { rounds: 5, share: 0.8, straight: 0.03 } as const

export const toward = (from: Place, to: Place): number => Math.atan2(to.z - from.z, to.x - from.x)
/** The direction in which the player looks, as an angle from +x to +z. */
export const sightLine = ({ yaw }: Pick<Watcher, 'yaw'>): number => Math.atan2(-Math.cos(yaw), -Math.sin(yaw))
export const aside = ({ x, z }: Place, angle: number, distance: number): Place => ({ x: x + Math.cos(angle) * distance, z: z + Math.sin(angle) * distance })

/** How deep the water is at a place where it can stand, metres, or null where it cannot. */
const depthFor = ({ habitat, watcher }: Scene, walker: Walker, at: Place): number | null => {
  if (levelDistance(watcher, at) < walker.shy * nearness(watcher) || !habitat.isFree(at.x, at.z, walker.room)) return null
  if (walker.avoids?.some((other) => levelDistance(other, at) < other.r)) return null
  const depth = habitat.depthAt(at.x, at.z)
  return (walker.swims ? depth >= walker.depth : depth <= walker.depth) ? depth : null
}
export const isPassable = (scene: Scene, walker: Walker, at: Place): boolean => depthFor(scene, walker, at) !== null

/** The next step of a way: `course` is the direction of the one before. */
const nextStep = (scene: Scene, walker: Walker, here: Place, wanted: number, course: number, looksAhead: boolean): { readonly there: Place; readonly course: number } | null => {
  const { habitat } = scene
  const height = habitat.heightAt(here.x, here.z)
  let best = null
  let least = Infinity
  for (const turn of TURNS) {
    // The others turn even further.
    if (Math.abs(turn) >= least) break
    const heading = wanted + turn
    const there = aside(here, heading, STEP)
    const rise = walker.swims ? 0 : Math.abs(habitat.heightAt(there.x, there.z) - height) / STEP
    let cost = Math.abs(turn) + WEIGHTS.steep * Math.max(0, rise - walker.easy) + WEIGHTS.bend * Math.abs(turnBetween(course, heading))
    // Whether something is in the way takes longest to find out. The edge of a cliff may be narrower than a step.
    if (rise > walker.steep || cost >= least || habitat.isWall((here.x + there.x) / 2, (here.z + there.z) / 2)) continue
    const depth = depthFor(scene, walker, there)
    if (depth === null) continue
    if (depth > 0 && !walker.swims) cost += WEIGHTS.wet
    if (looksAhead) for (const [metres, costs] of SEES) if (cost < least && !isPassable(scene, walker, aside(here, heading, metres))) cost += costs
    if (cost >= least) continue
    best = { there, course: heading }
    least = cost
  }
  return best
}

/** Without the corners of single steps. The ends and the first `kept` places stay where they are, and nobody has to go where it is too steep, too narrow or too deep. */
export const tighten = (scene: Scene, walker: Walker, way: readonly Place[], kept = 1): readonly Place[] => {
  const { habitat } = scene
  const places = [...way]
  const heights = places.map(({ x, z }) => (walker.swims ? 0 : habitat.heightAt(x, z)))
  const steepness = (n: number, height: number, at: Place): number => Math.abs(heights[n]! - height) / Math.max(0.1, levelDistance(places[n]!, at))
  for (let round = 0, moved = true; round < BAND.rounds && moved; round++) {
    moved = false
    for (let n = kept; n < places.length - 1; n++) {
      const [before, here, after] = [places[n - 1]!, places[n]!, places[n + 1]!]
      const middle = { x: (before.x + after.x) / 2, z: (before.z + after.z) / 2 }
      if (levelDistance(here, middle) < BAND.straight) continue
      const there = { x: lerp(here.x, middle.x, BAND.share), z: lerp(here.z, middle.z, BAND.share) }
      const height = walker.swims ? 0 : habitat.heightAt(there.x, there.z)
      // Who went slantwise up a hill does not go straight up because that is shorter.
      const steep = Math.max(walker.easy, steepness(n - 1, heights[n]!, here), steepness(n + 1, heights[n]!, here))
      if (Math.max(steepness(n - 1, height, there), steepness(n + 1, height, there)) > steep) continue
      if ([before, after].some((other) => habitat.isWall((there.x + other.x) / 2, (there.z + other.z) / 2)) || !isPassable(scene, walker, there)) continue
      places[n] = there
      heights[n] = height
      moved = true
    }
  }
  return places
}

type Heading = (at: Place) => number
type IsDone = (at: Place) => boolean

/** Step by step from here. `facing`: where somebody looks who stands there already, and has to turn first. */
const stepsFrom = (scene: Scene, walker: Walker, from: Place, heading: Heading, metres: number, isDone: IsDone, facing: number, looksAhead: boolean): readonly Place[] => {
  const way: Place[] = [from]
  let course = facing
  for (let n = 0; n < metres / STEP; n++) {
    const here = way.at(-1)!
    if (isDone(here)) break
    const next = nextStep(scene, walker, here, course + clamp(turnBetween(course, heading(here)), -MOST_TURN, MOST_TURN), course, looksAhead)
    if (!next) break
    way.push(next.there)
    course = next.course
  }
  return way
}

/** About where a way would lead: to compare many of them. The one that is gone in the end has to be a `findWay`. */
export const roughWay = (scene: Scene, walker: Walker, from: Place, heading: Heading, metres: number, facing = heading(from)): readonly Place[] =>
  stepsFrom(scene, walker, from, heading, metres, () => false, facing, false)

/** A way around trunks, rocks, deep water and steep banks. It ends early where nothing leads on. */
export const findWay = (scene: Scene, walker: Walker, from: Place, heading: Heading, metres: number, isDone: IsDone = () => false, facing?: number): readonly Place[] =>
  // The first step leads where it looks.
  tighten(scene, walker, stepsFrom(scene, walker, from, heading, metres, isDone, facing ?? heading(from), true), facing === undefined ? 1 : 2)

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

/** Metres from one end of a way to the other. */
export const levelLength = (way: readonly Place[]): number => way.reduce((sum, at, n) => (n === 0 ? 0 : sum + levelDistance(at, way[n - 1]!)), 0)

/** From here on it is only one step more, metres. */
const CLOSE = 0.9
/** Around something a way gets longer than the straight line: so many times, and so many metres. */
const DETOUR = { times: 1.6, metres: 2 } as const

/** From one place to another, or null if no way leads there. `facing`: where somebody looks who has to turn first. */
export const wayTo = (scene: Scene, walker: Walker, from: Place, to: Place, facing?: number): readonly Place[] | null => {
  const isClose = (at: Place): boolean => levelDistance(at, to) < CLOSE
  const way = findWay(scene, walker, from, (at) => toward(at, to), levelDistance(from, to) * DETOUR.times + DETOUR.metres, isClose, facing)
  return isClose(way.at(-1)!) ? [...way, to] : null
}

/** Seconds between the decision to come and being seen: a walking player is further on by then. */
const LEAD = 7
const LONGEST = 48
/** Shorter ways are not worth coming, metres. */
const SHORTEST = 9

/** Two tracks through the forest, both from the place where something is to be done outwards. Nobody sees where the first one ends. */
export interface Tracks { readonly come: readonly Place[]; readonly go: readonly Place[] }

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

/** From somewhere out of sight to the middle of the view of the player, and on until they are out of sight again. `isAlone`: nobody comes behind it. */
export const crossView = (scene: Scene, walker: Walker, isAlone = true): Tracks | null => {
  const { watcher, random } = scene
  const side = random() < 0.5 ? -1 : 1
  const middle = middleOfView(scene, walker, side)
  if (!middle) return null
  const { bearing, focus } = middle
  const isHidden = (at: Place): boolean => !canSee(watcher, at)
  // One track, looked for from its middle to both sides.
  const course = wandering(bearing - side * (Math.PI / 2) + between(random, -0.45, 0.45), random)
  const come = findWay(scene, walker, focus, (at) => course(at) + Math.PI, LONGEST, isHidden)
  if (!isHidden(come.at(-1)!)) return null
  const go = findWay(scene, walker, focus, course, LONGEST, isHidden)
  // Where nothing leads on several of them would stand at its end, and in each other.
  const isDeadEnd = !isAlone && !isHidden(go.at(-1)!) && go.length * STEP < LONGEST
  return isDeadEnd || go.length * STEP < SHORTEST ? null : { come, go }
}
