import type { AnimalKind, Look } from '../../config/fauna'
import type { Season } from '../../config/settings'
import { levelDistance } from '../../core/math'
import { between, type Random } from '../../core/random'
import { WORLD, zAt } from '../../world/stream'
import { boars, deer, type Member } from './plans'
import { move, stay, type Leg } from './route'
import { isInSight } from './sight'
import { aside, cutWay, findWay, isPassable, onGround, STEP, toward, wandering, WALKERS, type Place, type Range, type Runner, type Scene, type Walker } from './walking'
import { canSee, type Watcher } from './watcher'

/**
 * Animals that a camera meets on its flight up or down the stream. It is past every place after a few seconds, and hardly ever
 * would somebody come by just then. So they stand beside its way already, and are in the picture when it comes near.
 */

/** Who is met, and how often compared to the others. Smaller ones would not be noticed from the air. */
const MET: Readonly<Partial<Record<AnimalKind, number>>> = { roeDeer: 4, hare: 2, fox: 1.6, wildBoar: 1.6, squirrel: 1, mallards: 5 }
type Met = Extract<Runner, 'roeDeer' | 'hare' | 'fox' | 'wildBoar' | 'squirrel' | 'mallards'>

/** How far from the middle of the stream, metres: the smaller, the nearer. Ducks are on the water. */
const BESIDE: Readonly<Record<Met, Range>> = { roeDeer: [5, 14], wildBoar: [5, 13], fox: [4, 11], hare: [3.5, 9], squirrel: [3, 7], mallards: [0, 5] }
/** The most of a herd that stand there, metres between two of them, and how much wider a place is for each of them. */
const GROUP = { most: 5, gap: 1.9, wider: 0.45 } as const
/** Places that are compared for a group, and for everybody in it. */
const TRIES = { group: 9, member: 8 } as const
/** They have to be seen from these places on the way of the camera, metres before it is beside them, and from so many of them. */
const SEEN_FROM = [44, 34, 25, 17, 11] as const
const SEEN_OFTEN = 3
/** About how high it flies above the stream, metres. */
const FLIES = 2.6
/**
 * So near to its ends the land is not worth a place, and so near the camera turns round, metres. When it is slower than this, m/s, it
 * does so, and meets those next that are behind it as long as it looks the other way.
 */
const ENDS = { land: 12, turns: 45, slow: 1.5 } as const

/** What they do: feed, look up now and then, go on a little. Seconds, how often, and metres: between two stops, and in all. */
const LINGERS = { rest: [2.5, 7], look: [1.5, 3], looks: 0.4, strolls: 4, stroll: [2.2, 5], way: [7, 14] } as const
/** They go on for so long at least: until the camera is past, seconds. */
const LASTS = 26
/**
 * So many of those with long legs cross the stream in front of the camera instead: when it is this near, metres, and so far. They look
 * up before they do, and each one goes a little later than the one before, seconds.
 */
const CROSSES = { share: 0.35, near: [26, 42], way: 26, look: 1.2, later: 0.45 } as const
/** The camera is hardly ever slower than this on its way, m/s. */
const SLOWEST = 3
const RUNNERS: ReadonlySet<Met> = new Set(['roeDeer', 'fox', 'hare'])
/** All around a duck there has to be water, metres. */
const SWIMS = 1.3

export const isTurning = ({ x, speedX }: Pick<Watcher, 'x' | 'speedX'>): boolean =>
  Math.abs(speedX) < ENDS.slow && (x < WORLD.playMinX + ENDS.turns || x > WORLD.playMaxX - ENDS.turns)
/** Which way along the stream a camera flies, or will fly when it has turned round: 1 is downstream. */
export const headsFor = ({ x, yaw, speedX }: Pick<Watcher, 'x' | 'yaw' | 'speedX'>): 1 | -1 => {
  if (isTurning({ x, speedX })) return x < 0 ? 1 : -1
  return (Math.abs(speedX) > ENDS.slow ? speedX : -Math.sin(yaw)) > 0 ? 1 : -1
}

/** A camera that has just jumped sees nothing yet: the picture is dark, and they may turn up anywhere. */
type Meeting = Scene & { readonly isDark: boolean }

const suits = (scene: Meeting, walker: Walker, at: Place): boolean => {
  if (!isPassable(scene, walker, at) || (!scene.isDark && canSee(scene.watcher, at))) return false
  if (!walker.swims) return scene.habitat.depthAt(at.x, at.z) === 0
  return [0, 1, 2, 3].every((n) => scene.habitat.depthAt(aside(at, n * 1.57, SWIMS).x, aside(at, n * 1.57, SWIMS).z) >= walker.depth)
}

/** From how many places on its way the camera sees somebody here. It follows the stream. */
const showing = ({ habitat, watcher }: Scene, at: Place, heads: number): number => SEEN_FROM.filter((metres) => {
  const x = at.x - heads * metres
  const z = zAt(x, 0)
  return isInSight({ habitat, watcher: { ...watcher, x, z, eye: habitat.levelAt(x, z) + FLIES } }, at)
}).length

/** The place from which most is seen of them, `ahead` of the camera, where it cannot see them yet. */
const findPlace = (scene: Meeting, kind: Met, [near, far]: Range): Place | null => {
  const { watcher, random } = scene
  const heads = headsFor(watcher)
  let best: { readonly at: Place; readonly shows: number } | null = null
  for (let n = 0; n < TRIES.group && (best?.shows ?? 0) < SEEN_FROM.length; n++) {
    const x = watcher.x + heads * between(random, near, far)
    if (x < WORLD.playMinX + ENDS.land || x > WORLD.playMaxX - ENDS.land) return null
    const at = { x, z: zAt(x, (random() < 0.5 ? -1 : 1) * between(random, ...BESIDE[kind])) }
    if (!suits(scene, WALKERS[kind], at)) continue
    const shows = showing(scene, at, heads)
    if (shows >= SEEN_OFTEN && shows > (best?.shows ?? 0)) best = { at, shows }
  }
  return best?.at ?? null
}

/** Around the first one, and none in the place of another. */
const spread = (scene: Meeting, walker: Walker, first: Place, count: number): readonly Place[] => {
  const { random } = scene
  const places = [first]
  for (let n = 0; n < count * TRIES.member && places.length < count; n++) {
    const at = aside(first, random() * 2 * Math.PI, GROUP.gap * between(random, 1, 1 + GROUP.wider * count))
    if (places.every((other) => levelDistance(at, other) > GROUP.gap * 0.8) && suits(scene, walker, at)) places.push(at)
  }
  return places
}

/** It feeds, looks up and goes on a little, until the camera is gone. */
const linger = (scene: Scene, walker: Walker, from: Place): readonly Leg[] | null => {
  const { random } = scene
  const way = findWay(scene, walker, from, wandering(random() * 2 * Math.PI, random), between(random, ...LINGERS.way))
  if (way.length < 4) return null
  const points = onGround(scene, walker, way)
  let at = 0
  const cuts = Array.from({ length: LINGERS.strolls }, () => (at += between(random, ...LINGERS.stroll)))
  const legs = cutWay(points, cuts).flatMap((part): readonly Leg[] => [
    stay(walker.rest[Math.floor(random() * walker.rest.length)]!, between(random, ...LINGERS.rest)),
    ...(random() < LINGERS.looks && !walker.swims ? [stay('watch', between(random, ...LINGERS.look))] : []), move(part, ...walker.slow),
  ])
  const lasts = legs.reduce((sum, leg) => sum + (leg.type === 'stay' ? leg.seconds : leg.lengths.at(-1)! / leg.speed), 0)
  return [...legs, stay(walker.rest[0]!, Math.max(1, LASTS - lasts))]
}

/** It feeds until the camera is near, and crosses the stream in front of it. */
const cross = (scene: Scene, walker: Walker, from: Place, near: number, runs: boolean, n: number): readonly Leg[] | null => {
  const { watcher, random } = scene
  const other = zAt(from.x, 0) < from.z ? -1 : 1
  const heading = toward(from, { x: from.x - headsFor(watcher) * between(random, -3, 5), z: from.z + other * 10 })
  const way = findWay(scene, walker, from, wandering(heading, random, 0.15), CROSSES.way)
  if (way.length * STEP < CROSSES.way / 2) return null
  const wait = Math.max(0, (levelDistance(watcher, from) - near) / Math.max(SLOWEST, Math.abs(watcher.speedX)) - CROSSES.look)
  return [stay('graze', wait + (n + 1) * CROSSES.later), stay('watch', CROSSES.look), move(onGround(scene, walker, way), ...(runs ? walker.flight : walker.quick))]
}

const looksOf = (scene: Scene, kind: Met, season: Season): readonly (readonly [look: Look, scale: number])[] => {
  const { random } = scene
  const count = (from: number, to: number): number => from + Math.floor(random() * (to - from + 1))
  switch (kind) {
    case 'roeDeer': return deer(scene, season).looks
    case 'wildBoar': return boars(scene, season).looks
    case 'fox': return [['fox', 1]]
    case 'hare': return Array.from({ length: count(1, season === 'spring' ? 3 : 2) }, () => ['hare', 1] as const)
    case 'squirrel': return [[season === 'winter' || season === 'lateAutumn' ? 'squirrelWinter' : random() < 0.3 ? 'squirrelDark' : 'squirrel', 1]]
    case 'mallards': return Array.from({ length: count(2, 4) }, (_, n) => [n % 2 === 0 ? 'drake' : 'duck', 1] as const)
  }
}

/** One of those who are about in this season. `about`: whether a kind is. */
export const whoIsMet = (random: Random, about: (kind: AnimalKind) => boolean): Met | null => {
  const kinds = (Object.entries(MET) as [Met, number][]).filter(([kind]) => about(kind))
  let left = random() * kinds.reduce((sum, [, share]) => sum + share, 0)
  return kinds.find(([, share]) => (left -= share) <= 0)?.[0] ?? null
}

/** A group beside the way of the camera, so many metres ahead of it. Null if nobody of this kind could stand and be seen there. */
export const alongTheWay = (scene: Meeting, kind: Met, season: Season, ahead: Range): readonly Member[] | null => {
  if (kind === 'mallards' && scene.isFrozen) return null
  const [walker, { random }] = [WALKERS[kind], scene]
  const first = findPlace(scene, kind, ahead)
  if (!first) return null
  const looks = looksOf(scene, kind, season).slice(0, GROUP.most)
  const crosses = RUNNERS.has(kind) && random() < CROSSES.share
  const [near, runs] = [between(random, ...CROSSES.near), random() < 0.5]
  const members = spread(scene, walker, first, looks.length).flatMap((from, n): readonly Member[] => {
    const legs = (crosses ? cross(scene, walker, from, near, runs, n) : null) ?? linger(scene, walker, from)
    return legs ? [{ look: looks[n]![0], scale: looks[n]![1], wait: 0, legs }] : []
  })
  return members.length > 0 ? members : null
}
