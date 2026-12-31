import type { Season } from '../../config/settings'
import { levelDistance, vec3, type Vec3 } from '../../core/math'
import { between, pick, type Random } from '../../core/random'
import { FEEDER, TRAY } from '../../world/feeder/place'
import { localOf, placeIn } from '../../world/site'
import { dashes, fromTreeToTree, landingOf, trunksNear, type Climbing } from './climbing'
import type { Member } from './company'
import { fly, flyAway, isTooClose, outOfSight, perchNear, pickCount, type SongbirdHabits } from './flying'
import { flockOf, together, type Songbird } from './plans'
import { stay, type Leg } from './route'
import { crumbsFor } from './stalls'
import { nearness } from './trust'
import { isPassable, wayTo, WALKERS, type Scene } from './walking'

/** Small ones at the feeder: a squirrel beside it, and birds on the rim of the tray. */

/** From how far away a squirrel comes, how far apart its two trees are, how many pairs of them are tried, and places beside the tray: metres. */
const TREES = { near: [1.5, 12], apart: 2.5, tries: 6, places: 6 } as const
/** It sits upright and nibbles, seconds, so many times. */
const NIBBLES = { seconds: [6, 11], times: [2, 3], looks: [0.8, 2] } as const

/** Down a tree, to a cob that fell out of the tray, and up another tree. */
export const squirrelAtTray = (scene: Scene, season: Season): Climbing | null => {
  const { random, watcher } = scene
  // Not down the tree that somebody leans against.
  const trunks = trunksNear(scene, FEEDER, TREES.near).filter((tree) => levelDistance(watcher, tree) > WALKERS.squirrel.focus[0] * nearness(watcher))
  if (trunks.length < 2) return null
  for (let n = 0; n < TREES.tries; n++) {
    const [first, second] = [pick(random, trunks), pick(random, trunks)]
    const crumb = Array.from({ length: TREES.places }, () => crumbsFor(random, 'squirrel', 1).at).find((at) => isPassable(scene, WALKERS.squirrel, at))
    if (!crumb || levelDistance(first, second) < TREES.apart) continue
    const [start, end] = [landingOf(scene, first, crumb), landingOf(scene, second, crumb)]
    const [there, back] = [wayTo(scene, WALKERS.squirrel, start.out, crumb), wayTo(scene, WALKERS.squirrel, crumb, end.out)]
    if (!there || !back) continue
    const meal = (): readonly Leg[] => Array.from({ length: pickCount(random, NIBBLES.times) }, () => [stay('sit', between(random, ...NIBBLES.seconds)), stay('stand', between(random, ...NIBBLES.looks))]).flat()
    return fromTreeToTree(scene, [first, crumb], [second, crumb], () => [...dashes(scene, [start.foot, ...there], season), ...meal(), ...dashes(scene, [...back, end.foot], season)])
  }
  return null
}

/** Twigs from which birds come down: metres around the feeder, and how many are looked at. How often they come, and for how long they stay: seconds. */
const TABLE = { twigs: 10, tries: 12, times: [2, 3], lands: [0.4, 1.1], pecks: [4, 9], waits: [2, 6] } as const
/** Places along the rim of the tray, metres from its middle, between the posts. */
const PLACES = [-0.52, -0.26, 0, 0.26, 0.52] as const
/** They come from the side on which they land, metres from the ridge: nobody flies through the roof. */
const BESIDE = 0.8
/** The side away from the hide is behind the hay: how much less it is liked, 1 never before the other one. */
const BEHIND = 0.5

interface Seat { readonly a: number; readonly side: 1 | -1 }
/** Everybody has a place of its own, or they would sit in each other. */
const seats = (random: Random): readonly Seat[] =>
  PLACES.flatMap((a): readonly Seat[] => [{ a, side: -1 }, { a, side: 1 }]).map((seat) => ({ seat, rank: random() + (seat.side > 0 ? BEHIND : 0) }))
    .toSorted((one, other) => one.rank - other.rank).map(({ seat }) => seat)

const twigFor = (scene: Scene, side: number): Vec3 | null => {
  for (let n = 0; n < TABLE.tries; n++) {
    const twig = perchNear(scene, FEEDER, TABLE.twigs)
    if (twig && localOf(FEEDER, twig.x, twig.z)[1] * side > BESIDE && !isTooClose(scene, twig)) return twig
  }
  return null
}

/** From a twig down to the rim and back, a few times, as birds do at a table. */
const atTable = (scene: Scene, { speed, voice, sings }: SongbirdHabits, { a, side }: Seat): readonly Leg[] | null => {
  const { random, habitat } = scene
  const start = outOfSight(scene, between(random, 4, 9))
  const twigs = Array.from({ length: pickCount(random, TABLE.times) + 1 }, () => twigFor(scene, side)).filter((twig) => twig !== null)
  const [x, z] = placeIn(FEEDER, a, side * (TRAY.halfB + 0.02))
  const rim = vec3(x, habitat.heightAt(FEEDER.x, FEEDER.z) + TRAY.rim, z)
  if (!start || twigs.length < 2 || isTooClose(scene, rim)) return null
  const flight = { speed, bounces: true }
  const legs = twigs.flatMap((twig, n): readonly Leg[] => [
    ...(n === 0 ? [fly(scene, start, twig, flight)] : [
      fly(scene, twigs[n - 1]!, rim, flight), stay('perch', between(random, ...TABLE.lands)), stay('peck', between(random, ...TABLE.pecks)), fly(scene, rim, twig, flight),
    ]),
    stay('perch', between(random, ...TABLE.waits), random() < sings ? voice : undefined),
  ])
  return [...legs, flyAway(scene, twigs.at(-1)!, flight)]
}

export const birdsAtTray = (kind: Songbird) => (scene: Scene, season: Season): readonly Member[] | null => {
  const flock = flockOf(kind, scene, season)
  const free = seats(scene.random).values()
  return together(scene, flock, () => {
    const seat = free.next().value
    return seat ? atTable(scene, flock.habits, seat) : null
  })
}
