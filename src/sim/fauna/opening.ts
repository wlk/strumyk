import type { Season } from '../../config/settings'
import { lerp, smoothstep } from '../../core/math'
import { between } from '../../core/random'
import { distanceToWalls } from '../../world/site'
import { SPECIES } from '../../world/treeSkeleton'
import { deer, type Member } from './plans'
import { move, stay, type Leg, type Waypoint } from './route'
import { aside, cutWay, findWay, isPassable, onGround, sightLine, STEP, toward, wandering, WALKERS, type Place, type Scene } from './walking'
import { distanceTo } from './watcher'

/** The scene at the beginning of every walk: deer that are there already when the mist opens, and take notice of the player. */

/** Where they may stand: metres from the player, and radians beside the middle of the view. An upright phone shows 0.43 to each side. */
const DISTANCES = [10.5, 11.5, 12.5, 14, 16] as const
const BEARINGS = [-0.36, -0.27, -0.18, -0.09, 0, 0.09, 0.18, 0.27, 0.36] as const
/** Which way they walk, radians from straight across the view: rather a little away from the player than toward them. */
const COURSES = [0.25, 0, 0.5, 0.8] as const
/** Metres: how far they need to be able to walk, and how far the way is looked for. */
const LEAST_WAY = 10
const LONGEST_WAY = 40
/** Ways that bend around obstacles until they lead back are no good: at least this share of the metres must lead away. */
const STRAIGHT = 0.8
/** They have not noticed the player yet, so they stand nearer than they would come, metres. */
const UNAWARE = 9.5
/**
 * What makes a good stage. The way is looked at every so many metres, and the place where they stand counts several times.
 * `wide`: radians beside the middle of the view up to which they are easily seen. `covered`: what is left if wood or rocks
 * hide the legs, `low`: if they stand far below the eyes, where they are lost against the ground; `below`: metres.
 */
const STAGE = { every: 2, standing: 3, wide: 0.5, near: 10.5, covered: 0.6, low: 0.55, below: 2.2 } as const
/** Metres in front of them in which low things hide their legs. */
const COVER = { from: 0.8, to: 4, every: 0.8, room: 0.05 } as const
/** A whole herd would be a spectacle, and this is a quiet moment. */
const MOST = 3
const GAP = 2.4
/** Heights of what looks and what is looked at, metres. */
const SIGHT = { eye: 1.6, chest: 0.65, every: 0.5, clear: 1, beside: 0.2 } as const
/** They keep off the ice, metres of water below it. */
const ON_ICE = 0.03

/** What they do, in turn: seconds, and metres between the stops. */
const SCRIPT = { feed: 4.5, look: 3.6, feedAgain: 3.2, glance: 1.2, stroll: 4.5, lookBack: 2.4, onward: 5, last: 2.8 } as const
/** The others do the same a moment later, and nobody goes on before the one in front does, seconds. */
const LATER = 0.7

/** Whether neither a trunk nor a wall nor the ground hides somebody from the player. */
export const isInSight = ({ habitat, watcher }: Pick<Scene, 'habitat' | 'watcher'>, at: Place): boolean => {
  const length = distanceTo(watcher, at)
  const [dx, dz] = [(at.x - watcher.x) / length, (at.z - watcher.z) / length]
  const [from, to] = [habitat.heightAt(watcher.x, watcher.z) + SIGHT.eye, habitat.heightAt(at.x, at.z) + SIGHT.chest]
  const isHidden = habitat.trees.between(Math.min(watcher.x, at.x) - 1, Math.max(watcher.x, at.x) + 1).some(({ x, z, species, scale }) => {
    const { radius, footprint } = SPECIES[species]!
    const along = (x - watcher.x) * dx + (z - watcher.z) * dz
    return along > 0 && along < length && Math.abs((x - watcher.x) * dz - (z - watcher.z) * dx) < (radius + footprint) * scale + SIGHT.beside
  })
  if (isHidden) return false
  for (let done: number = SIGHT.clear; done < length - SIGHT.clear; done += SIGHT.every) {
    const [x, z] = [watcher.x + dx * done, watcher.z + dz * done]
    if (habitat.heightAt(x, z) > lerp(from, to, done / length) || distanceToWalls(x, z) < SIGHT.beside) return false
  }
  return true
}

/** Both ways begin where the first one stands. The others stand on the way behind it. */
interface Stage { readonly ahead: readonly Waypoint[]; readonly behind: readonly Waypoint[] }

const lengthsOf = (points: readonly Waypoint[]): readonly number[] => move(points, 'walk', 1).lengths

/** How well somebody can be seen at this place: 0 not at all, 1 near, free and as high as the eyes. */
const showing = (scene: Pick<Scene, 'habitat' | 'watcher'>, at: Place): number => {
  const { habitat, watcher } = scene
  const angle = toward(watcher, at) - sightLine(watcher)
  if (Math.cos(angle) < Math.cos(STAGE.wide) || !isInSight(scene, at)) return 0
  const back = toward(at, watcher)
  let isCovered = false
  for (let d: number = COVER.from; d < COVER.to && !isCovered; d += COVER.every) {
    const { x, z } = aside(at, back, d)
    isCovered = !habitat.isFree(x, z, COVER.room)
  }
  const height = habitat.heightAt(at.x, at.z) + SIGHT.chest - habitat.heightAt(watcher.x, watcher.z) - SIGHT.eye
  return (STAGE.near / Math.max(STAGE.near, distanceTo(watcher, at))) * (isCovered ? STAGE.covered : 1) * lerp(STAGE.low, 1, smoothstep(-STAGE.below, 0, height))
}

/** The place from which most can be seen of them, with room to stand and a way out. */
const findStage = (scene: Scene): Stage | null => {
  const { watcher, random, habitat, isFrozen } = scene
  const walker = { ...WALKERS.roeDeer, shy: UNAWARE, ...(isFrozen && { depth: ON_ICE }) }
  const steps = LEAST_WAY / STAGE.every
  let best: { readonly place: Place; readonly heading: number; readonly course: (at: Place) => number; readonly worth: number } | null = null
  for (const distance of DISTANCES) for (const beside of BEARINGS) {
    const place = aside(watcher, sightLine(watcher) + beside, distance)
    // With dry feet: down in the bed of the stream nobody would see them.
    if (!isPassable(scene, walker, place) || habitat.depthAt(place.x, place.z) > 0) continue
    const standing = showing(scene, place) * STAGE.standing
    // Even the best way from here could not make up for it.
    if (standing === 0 || standing + steps <= (best?.worth ?? 0)) continue
    for (const away of COURSES) for (const side of [-1, 1]) {
      const heading = toward(watcher, place) + side * (Math.PI / 2 - away)
      const course = wandering(heading, random)
      const way = findWay(scene, walker, place, course, LEAST_WAY)
      const end = way.at(-1)!
      if (Math.hypot(end.x - place.x, end.z - place.z) < LEAST_WAY * STRAIGHT) continue
      const worth = standing + Array.from({ length: steps }, (_, n) => showing(scene, way[Math.round(((n + 1) * STAGE.every) / STEP)] ?? end)).reduce((sum, value) => sum + value, 0)
      if (worth > (best?.worth ?? 0)) best = { place, heading, course, worth }
    }
  }
  if (!best) return null
  const { place, heading, course } = best
  const back = findWay(scene, walker, place, () => heading + Math.PI, GAP * MOST, (at) => !isInSight(scene, at))
  return { ahead: onGround(scene, walker, findWay(scene, walker, place, course, LONGEST_WAY)), behind: onGround(scene, walker, back) }
}

const act = ({ random }: Scene, points: readonly Waypoint[], n: number): readonly Leg[] => {
  const { slow, quick } = WALKERS.roeDeer
  const later = n * LATER
  const [stroll = [], onward = [], away = []] = cutWay(points, [SCRIPT.stroll, SCRIPT.stroll + SCRIPT.onward])
  const walk = (part: readonly Waypoint[], [gait, speed]: typeof slow): readonly Leg[] => (part.length > 1 ? [move(part, gait, speed)] : [])
  return [
    stay('graze', SCRIPT.feed + later * between(random, 0.4, 1)), stay('watch', SCRIPT.look), stay('graze', SCRIPT.feedAgain), stay('watch', SCRIPT.glance + later),
    ...walk(stroll, slow), stay('watch', SCRIPT.lookBack + later), ...walk(onward, slow), stay('graze', SCRIPT.last), ...walk(away, quick),
  ]
}

/** Who stands there when the walk begins, or null where there is no good place for them. */
export const opening = (scene: Scene, season: Season): readonly Member[] | null => {
  const stage = findStage(scene)
  if (!stage) return null
  const { ahead, behind } = stage
  const lengths = lengthsOf(behind)
  const herd = deer(scene, season).looks.slice(0, Math.min(MOST, 1 + Math.floor(lengths.at(-1)! / GAP)))
  return herd.map(([look, scale], n) => {
    const from = lengths.findIndex((length) => length >= n * GAP)
    return { look, scale, wait: 0, legs: act(scene, [...behind.slice(1, from + 1).toReversed(), ...ahead], n) }
  })
}
