import type { AnimalKind, Look } from '../../config/fauna'
import type { Season } from '../../config/settings'
import { levelDistance } from '../../core/math'
import { between, type Random } from '../../core/random'
import { WORLD, zAt } from '../../world/stream'
import type { Member } from './company'
import { busy, homesAround, isGoodPlace, noseOf, stopHere, usualRest, type Owner } from './errands'
import { boars, deer } from './plans'
import { move, stay, type Leg } from './route'
import { isInSight } from './sight'
import { aside, findWay, isPassable, onGround, sightLine, STEP, toward, wandering, WALKERS, type Place, type Range, type Runner, type Scene, type Walker } from './walking'
import { canSee, type Passing, type Watcher } from './watcher'

/**
 * Animals that a camera meets on its flight up or down the stream. It is past every place after a few seconds, and hardly ever
 * would somebody come by just then. So they stand beside its way already, and are in the picture when it comes near.
 */

/** Who is met, and how often compared to the others. Smaller ones would not be noticed from the air. */
const MET: Readonly<Partial<Record<AnimalKind, number>>> = { roeDeer: 4, hare: 2, fox: 1.6, wildBoar: 1.6, squirrel: 1, mallards: 5 }
export type Met = Extract<Runner, 'roeDeer' | 'hare' | 'fox' | 'wildBoar' | 'squirrel' | 'mallards'>

/** How far beside the middle of the picture, metres: the smaller, the nearer. Ducks are on the water, so far from the middle of the stream. */
const BESIDE: Readonly<Record<Met, Range>> = { roeDeer: [5, 14], wildBoar: [5, 13], fox: [4, 11], hare: [3.5, 9], squirrel: [3, 7], mallards: [0, 5] }
/** The most of a herd that stand there. */
const MOST = 5
/** Seen from these places on the way of the camera, metres before it passes, they would be in the picture all the time. */
const SEEN_FROM = [44, 34, 25, 17, 11] as const
/** At first they have to be seen from all of them, and from one less after every so many places that were tried in vain, down to `least`. */
const SEEN_OFTEN = { least: 2, tries: 5 } as const
/** After so many places somebody else is looked for: not everybody can stand everywhere. */
export const TRIES = (SEEN_FROM.length - SEEN_OFTEN.least + 1) * SEEN_OFTEN.tries
/** What is in the middle of the picture so many metres ahead of the camera: mostly its own way, but sometimes the side of the mountain. */
const LOOKS_AT = 25
/** Cosine of the angle from the middle of its picture within which somebody is seen well. */
const IN_PICTURE = Math.cos(0.75)
/** A camera whose way nobody knows follows the stream, about so high above it, metres. */
const FLIES = 2.6
/**
 * So near to its ends the land is not worth a place, and so near the camera turns round, metres. When it is slower than this, m/s, it
 * does so, and meets those next that are behind it as long as it looks the other way.
 */
const ENDS = { land: 12, turns: 45, slow: 1.5 } as const

/** They go on for so long: until the camera is past, seconds. Who finds nothing else that is worth a stop walks off then, so many metres. */
const LASTS = 26
const WALKS_OFF = 8
/**
 * So many of those with long legs cross in front of the camera instead: when it is this near, metres, and so far. They look
 * up before they do, and each one goes a little later than the one before, seconds.
 */
const CROSSES = { share: 0.35, near: [26, 42], way: 26, look: 1.2, later: 0.45, trots: 0.65 } as const
/** The camera is hardly ever slower than this on its way, m/s. */
const SLOWEST = 3
const RUNNERS: ReadonlySet<Met> = new Set(['roeDeer', 'fox', 'hare'])
/** They may stand on the side of a hill as well, up to so many metres per metre: where the camera looks up at the mountain there is hardly anything else. */
const SLOPE = 0.62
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
  if (!scene.isDark && canSee(scene.watcher, at)) return false
  if (!walker.swims) return isGoodPlace(scene, walker, at, SLOPE)
  return isPassable(scene, walker, at) && [0, 1, 2, 3].every((n) => scene.habitat.depthAt(aside(at, n * 1.57, SWIMS).x, aside(at, n * 1.57, SWIMS).z) >= walker.depth)
}

/** Where the camera is and looks when it passes a place of the stream. */
const wayOf = ({ habitat, watcher }: Scene): Passing => watcher.passes ?? ((x, heads) => {
  const z = zAt(x, 0)
  return { y: habitat.levelAt(x, z) + FLIES, z, yaw: (-heads * Math.PI) / 2 }
})

/** A place so many metres beside what the camera looks at shortly before it passes this x. */
const besideView = (scene: Scene, x: number, heads: 1 | -1, metres: number): Place => {
  const from = x - heads * LOOKS_AT
  const { z, yaw } = wayOf(scene)(from, heads)
  const line = sightLine({ yaw })
  return aside(aside({ x: from, z }, line, LOOKS_AT), line + Math.PI / 2, metres)
}

/** Whether the camera has somebody in its picture from so many places on its way to this x. */
const isShown = (scene: Scene, at: Place, x: number, heads: 1 | -1, often: number): boolean => {
  let left = SEEN_FROM.length
  let seen = 0
  for (const metres of SEEN_FROM) {
    const from = x - heads * metres
    const { y, z, yaw } = wayOf(scene)(from, heads)
    const watcher = { ...scene.watcher, x: from, z, yaw, eye: y }
    if (canSee(watcher, at, IN_PICTURE) && isInSight({ habitat: scene.habitat, watcher }, at)) seen++
    left--
    if (seen + left < often) return false
  }
  return true
}

/** One place `ahead` of the camera, if it is a good one: they can stand there, it cannot see them yet, and will for long. */
const tryPlace = (scene: Meeting, kind: Met, [near, far]: Range, tried: number): Place | null => {
  const { watcher, random } = scene
  const heads = headsFor(watcher)
  const x = watcher.x + heads * between(random, near, far)
  if (x < WORLD.playMinX + ENDS.land || x > WORLD.playMaxX - ENDS.land) return null
  const side = (random() < 0.5 ? -1 : 1) * between(random, ...BESIDE[kind])
  const at = WALKERS[kind].swims ? { x, z: zAt(x, side) } : besideView(scene, x, heads, side)
  const often = Math.max(SEEN_OFTEN.least, SEEN_FROM.length - Math.floor(tried / SEEN_OFTEN.tries))
  return suits(scene, WALKERS[kind], at) && isShown(scene, at, x, heads, often) ? at : null
}

/** It feeds until the camera is near, and crosses its way in front of it. */
const cross = (scene: Scene, { kind, walker, home: from }: Owner, near: number, trots: boolean, n: number): readonly Leg[] | null => {
  const { watcher, random } = scene
  const other = wayOf(scene)(from.x, headsFor(watcher)).z < from.z ? -1 : 1
  const heading = toward(from, { x: from.x - headsFor(watcher) * between(random, -3, 5), z: from.z + other * 10 })
  const way = findWay(scene, walker, from, wandering(heading, random, 0.15), CROSSES.way)
  if (way.length * STEP < CROSSES.way / 2) return null
  const wait = Math.max(0, (levelDistance(watcher, from) - near) / Math.max(SLOWEST, Math.abs(watcher.speedX)) - CROSSES.look)
  return [stay(usualRest(kind), wait + (n + 1) * CROSSES.later), stay('watch', CROSSES.look), move(onGround(scene, walker, way), ...(trots ? walker.quick : walker.slow))]
}

/** It looks for food around the place where it stands. Null for somebody who is hemmed in there. */
const feed = (scene: Scene, owner: Owner): readonly Leg[] | null => {
  const { walker, home } = owner
  const { legs } = busy(scene, owner, stopHere(scene, owner, { at: home, heading: scene.random() * 2 * Math.PI }), LASTS)
  if (legs.some(({ type }) => type === 'move')) return legs
  const way = findWay(scene, walker, home, wandering(scene.random() * 2 * Math.PI, scene.random), WALKS_OFF)
  return way.length > 1 ? [...legs, move(onGround(scene, walker, way), ...walker.slow)] : null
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

/**
 * A group beside the way of the camera, so many metres ahead of it. Only one place is looked at, because that takes a moment: null if it was not good
 * enough. `tried`: how many were not before.
 */
export const alongTheWay = (scene: Meeting, kind: Met, season: Season, ahead: Range, tried: number): readonly Member[] | null => {
  if (kind === 'mallards' && scene.isFrozen) return null
  const [walker, { random }] = [WALKERS[kind], scene]
  const first = tryPlace(scene, kind, ahead, tried)
  if (!first) return null
  const looks = looksOf(scene, kind, season).slice(0, MOST)
  const crosses = RUNNERS.has(kind) && random() < CROSSES.share
  // Nobody is after them: they trot or walk over, and never run.
  const [near, trots] = [between(random, ...CROSSES.near), random() < CROSSES.trots]
  const noses = looks.map(([look, scale]) => noseOf(look) * scale)
  const homes = homesAround(scene, first, noses, (at) => suits(scene, walker, at)).flatMap((home, n) => (home ? [{ ...home, nose: noses[n]!, n }] : []))
  const members = homes.flatMap((home, n): readonly Member[] => {
    const [look, scale] = looks[home.n]!
    const owner: Owner = { kind, look, scale, season, walker, home, others: homes.filter((other) => other !== home), steep: SLOPE }
    const legs = (crosses ? cross(scene, owner, near, trots, n) : null) ?? feed(scene, owner)
    return legs ? [{ look, scale, wait: 0, legs }] : []
  })
  return members.length > 0 ? members : null
}
