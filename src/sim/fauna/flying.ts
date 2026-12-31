import type { Voice } from '../../config/fauna'
import { add, clamp, distance, lerp, levelDistance, rotate, scale, vec3, type Vec3 } from '../../core/math'
import { between, pick, type Random } from '../../core/random'
import { distanceToWalls } from '../../world/site'
import { pondWeight, WORLD, zAt } from '../../world/stream'
import { TREE_SHAPES, treeRotation } from '../../world/treeShapes'
import { isClimbable, onTrunk, trunksNear } from './climbing'
import { move, stay, UP, type Gait, type Leg, type Move, type Waypoint } from './route'
import { nearness } from './trust'
import { aside, findWay, onGround, sightLine, toward, wandering, WALKERS, type Place, type Scene } from './walking'
import { ahead, canSee } from './watcher'

/** Distance between two points of a flight, metres. */
const POINT = 1
/** Small birds beat their wings in bursts and sink in between: height and length of these waves, metres. */
const BOUNCE = { height: 0.22, length: 4.5 } as const
/** Ways around a trunk in the middle of a flight, and around the tower, metres to the side. */
const BOWS = [0, 1.6, -1.6, 3.2, -3.2, 7, -7, 11, -11] as const
/** Room that wings need, metres. */
const WINGS = 0.22
const LEAST_HEIGHT = 0.7

/** Nobody wants wings in their face: this far from the head of somebody who sits, and how high it is above the ground, metres. */
const FACE = { room: 1.4, height: 1.1 } as const

const isClearOfFace = ({ watcher: { x, z, stillness = 0 }, habitat }: Scene): ((way: readonly Vec3[]) => boolean) => {
  const [y, room] = [habitat.heightAt(x, z) + FACE.height, FACE.room * stillness]
  return (way) => way.every((at) => Math.hypot(at.x - x, at.y - y, at.z - z) >= room)
}

interface Flight { readonly speed: number; readonly gait?: Gait; readonly bounces?: boolean; readonly voice?: Voice }

const bow = (from: Vec3, to: Vec3, sideways: number, bounces: boolean): readonly Vec3[] => {
  const length = distance(to, from)
  const count = Math.max(3, Math.ceil(length / POINT))
  const angle = toward(from, to) + Math.PI / 2
  return Array.from({ length: count + 1 }, (_, n) => {
    const t = n / count
    const arch = Math.sin(Math.PI * t)
    const { x, z } = aside({ x: lerp(from.x, to.x, t), z: lerp(from.z, to.z, t) }, angle, sideways * arch)
    const wave = bounces ? Math.sin((t * length * 2 * Math.PI) / BOUNCE.length) * BOUNCE.height * arch : 0
    return vec3(x, lerp(from.y, to.y, t) + arch * Math.min(1.2, length * 0.05) + wave, z)
  })
}

const isOutside = (way: readonly Vec3[]): boolean => way.slice(1, -1).every(({ x, z }) => distanceToWalls(x, z) > WINGS)
/** Some ways lead through the tower whichever side one takes. */
const avoidsWalls = ({ points }: Move): boolean => isOutside(points.map(({ at }) => at))

/** Through the forest from one place to another, around trunks where that is possible. */
export const fly = (scene: Scene, from: Vec3, to: Vec3, { speed, gait = 'fly', bounces = false, voice }: Flight): Move => {
  const { habitat } = scene
  const isPolite = isClearOfFace(scene)
  // Made one by one: mostly the first one is good, and a plan has to be ready within one step.
  const find = (suits: (way: readonly Vec3[]) => boolean): readonly Vec3[] | undefined => BOWS.values().map((sideways) => bow(from, to, sideways, bounces)).find((way) => isPolite(way) && suits(way))
  const isOpen = (way: readonly Vec3[]): boolean => way.slice(1, -1).every(({ x, z }) => habitat.isFree(x, z, WINGS))
  // A bird may slip past a trunk that is too close, but not through a wall.
  const way = find(isOpen) ?? find(isOutside) ?? bow(from, to, 0, bounces)
  // The ends are right as they are: on a twig, on the ground or in the water.
  const points = way.map((at, n): Waypoint => ({ up: UP, at: n === 0 || n === way.length - 1 ? at : vec3(at.x, Math.max(at.y, habitat.levelAt(at.x, at.z) + Math.min(LEAST_HEIGHT, n * 0.3, (way.length - 1 - n) * 0.3)), at.z) }))
  return move(points, gait, speed, voice)
}

const inAir = ({ habitat }: Scene, { x, z }: Place, height: number): Vec3 => vec3(x, habitat.levelAt(x, z) + height, z)

const HIDE = { least: 22, most: 34, tries: 8 } as const

/** Somewhere out of sight, above the ground. */
export const outOfSight = (scene: Scene, height: number): Vec3 | null => {
  const { watcher, random } = scene
  for (let n = 0; n < HIDE.tries; n++) {
    const place = aside(watcher, sightLine(watcher) + Math.PI + between(random, -1.9, 1.9), between(random, HIDE.least, HIDE.most))
    if (!canSee(watcher, place) && distanceToWalls(place.x, place.z) > WINGS) return inAir(scene, place, height)
  }
  return null
}

/** Away from the player, more or less: radians to both sides, for the first try and more for every further one. */
const ESCAPE = { angle: 0.6, more: 0.35, tries: 8 } as const

/** Off into the distance, away from the player. */
export const flyAway = (scene: Scene, from: Vec3, flight: Flight): Leg => {
  const { random, watcher } = scene
  const leave = (n: number): Move => {
    const angle = ESCAPE.angle + ESCAPE.more * n
    const place = aside(from, toward(watcher, from) + between(random, -angle, angle), between(random, 34, 46))
    return fly(scene, from, inAir(scene, place, between(random, 6, 12)), flight)
  }
  for (let n = 0; n < ESCAPE.tries; n++) {
    const leg = leave(n)
    if (avoidsWalls(leg)) return leg
  }
  return leave(ESCAPE.tries)
}

/** Twigs that carry a bird: heights above the ground and least radius, metres. */
const PERCH = { low: 1.3, high: 6.5, radius: 0.004, tries: 40 } as const

export const perchNear = ({ habitat, random }: Scene, { x, z }: Place, reach: number): Vec3 | null => {
  const trees = habitat.trees.between(x - reach, x + reach).filter((tree) => Math.abs(tree.z - z) < reach)
  if (trees.length === 0) return null
  for (let n = 0; n < PERCH.tries; n++) {
    const tree = pick(random, trees)
    const { nodes, level } = pick(random, TREE_SHAPES[tree.species]![tree.shape]!.branches)
    if (level !== 1 && level !== 2) continue
    const node = nodes[1 + Math.floor(random() * (nodes.length - 1))]!
    const at = add(vec3(tree.x, tree.y, tree.z), rotate(treeRotation(tree), scale(node, tree.scale)))
    const height = at.y - habitat.heightAt(at.x, at.z)
    if (node.r * tree.scale < PERCH.radius || height < PERCH.low || height > PERCH.high || Math.hypot(at.x - x, at.z - z) > reach || distanceToWalls(at.x, at.z) < WINGS) continue
    return vec3(at.x, at.y + node.r * tree.scale, at.z)
  }
  return null
}

/** A place in the view of a player who goes on like this. */
const inView = ({ watcher, random }: Scene, [least, most]: readonly [number, number], seconds = 4): Place =>
  aside(ahead(watcher, seconds), sightLine(watcher) + between(random, -0.55, 0.55), between(random, least, most) * nearness(watcher))

export interface SongbirdHabits {
  readonly speed: number
  readonly focus: readonly [number, number]
  readonly stops: readonly [number, number]
  readonly seconds: readonly [number, number]
  /** Share of the stops that are on the ground. */
  readonly ground: number
  readonly voice?: Voice
  /** Share of the stops with a song or a call. */
  readonly sings: number
}

/** Too close to the player for a small bird. */
export const isTooClose = ({ watcher }: Scene, at: Pick<Vec3, 'x' | 'z'>): boolean => levelDistance(watcher, at) < WALKERS.blackbird.shy * nearness(watcher)

/** On the ground a bird pecks and looks around in turn, seconds. */
const FORAGES = { rests: ['peck', 'perch'], seconds: [1, 3.5] } as const
/** Pecking and hopping about. Returns null where there is no place to land. */
const forage = (scene: Scene, at: Place): { readonly landing: Vec3; readonly legs: readonly Leg[]; readonly end: Vec3 } | null => {
  const { random, habitat } = scene
  const walker = WALKERS.blackbird
  if (!habitat.isFree(at.x, at.z, 0.3) || habitat.depthAt(at.x, at.z) > 0 || isTooClose(scene, at)) return null
  const points = onGround(scene, walker, findWay(scene, walker, at, wandering(random() * 6.28, random, 1.2), between(random, 1.6, 4)))
  const legs: Leg[] = [stay('perch', between(random, 0.5, 1.5))]
  for (let n = 0; n < points.length - 1; n += 2) {
    legs.push(move(points.slice(n, n + 3), ...walker.slow), stay(pick(random, FORAGES.rests), between(random, ...FORAGES.seconds)))
  }
  return { legs, landing: points[0]!.at, end: points.at(-1)!.at }
}

export const pickCount = (random: Random, [from, to]: readonly [number, number]): number => Math.round(between(random, from, to))

/** From twig to twig and down to the ground, then on. Birds of a flock share the `places`. */
export const songbirdVisit = (scene: Scene, habits: SongbirdHabits, places: readonly Place[], reach: number): readonly Leg[] | null => {
  const { random } = scene
  const start = outOfSight(scene, between(random, 4, 9))
  if (!start) return null
  let here = start
  const legs: Leg[] = []
  const flight = { speed: habits.speed, bounces: true }
  for (const place of places) {
    const spot = random() < habits.ground ? forage(scene, aside(place, random() * 6.28, random() * reach)) : null
    if (spot) {
      const way = fly(scene, here, spot.landing, flight)
      if (!avoidsWalls(way)) continue
      legs.push(way, ...spot.legs)
      here = spot.end
      continue
    }
    const twig = perchNear(scene, place, reach + 1.5)
    if (!twig || isTooClose(scene, twig)) continue
    const way = fly(scene, here, twig, flight)
    if (!avoidsWalls(way)) continue
    legs.push(way, stay('perch', between(random, ...habits.seconds), random() < habits.sings ? habits.voice : undefined))
    here = twig
  }
  return legs.length === 0 ? null : [...legs, flyAway(scene, here, flight)]
}

export const placesInView = (scene: Scene, { stops, focus }: SongbirdHabits): readonly Place[] =>
  Array.from({ length: pickCount(scene.random, stops) }, () => inView(scene, focus))

/** Hitches up a trunk and hammers. */
export const woodpeckerVisit = (scene: Scene, drums: boolean): readonly Leg[] | null => {
  const { watcher, random } = scene
  const centre = inView(scene, [7, 15])
  const trunks = trunksNear(scene, centre, [0, 9]).filter((tree) => isClimbable(tree) && levelDistance(watcher, tree) > 5 * nearness(watcher)).toSorted(() => random() - 0.5).slice(0, 2)
  const start = outOfSight(scene, 7)
  if (!start || trunks.length === 0) return null
  let here = start
  const legs = trunks.flatMap((tree, n): readonly Leg[] => {
    const [angle, height] = [toward(tree, watcher) + between(random, -1, 1), between(random, 1.8, 4)]
    const spots = [0, 1, 2].map((k) => onTrunk(tree, height + k * 0.45, angle + k * 0.25))
    // It lands a little lower and hitches up, so that it points up the trunk.
    const landing = onTrunk(tree, height - 0.12, angle)
    const flight = fly(scene, here, landing.at, { speed: 8, bounces: true })
    here = spots.at(-1)!.at
    return [
      flight, move([landing, spots[0]!], 'climb', 0.6), stay('cling', between(random, 0.6, 1.4)), move(spots.slice(0, 2), 'climb', 0.5), stay('peck', between(random, 3, 6), drums && n === 0 ? 'drumming' : undefined),
      move(spots.slice(1), 'climb', 0.5), stay('peck', between(random, 2, 5)),
    ]
  })
  return [...legs, flyAway(scene, here, { speed: 8, bounces: true })]
}

const STREAM_FLIGHT = { reach: 46, step: 1.6, height: 0.75, near: 28 } as const
const withinWorld = (x: number): number => clamp(x, WORLD.playMinX + 14, WORLD.playMaxX - 4)

/** A blue flash low over the stream, from bend to bend. */
export const kingfisherVisit = (scene: Scene): readonly Leg[] | null => {
  const { watcher, habitat, random } = scene
  const middle = ahead(watcher, 2).x
  const ends = [-1, 1].map((side) => withinWorld(middle + side * STREAM_FLIGHT.reach))
  const [from, to] = random() < 0.5 ? ends : ends.toReversed()
  const start = { x: from!, z: zAt(from!, 0) }
  if (canSee(watcher, start) && levelDistance(watcher, start) < STREAM_FLIGHT.near) return null
  const count = Math.round(Math.abs(to! - from!) / STREAM_FLIGHT.step)
  if (count < 8) return null
  const wobble = random() * 6.28
  return [move(Array.from({ length: count + 1 }, (_, n) => {
    const x = lerp(from!, to!, n / count)
    const z = zAt(x, Math.sin(n * 0.4 + wobble) * 0.25)
    return { up: UP, at: vec3(x, habitat.levelAt(x, z) + STREAM_FLIGHT.height + 0.15 * Math.sin(n * 0.7 + wobble), z) }
  }), 'fly', 9.5)]
}

const POND = { search: 44, step: 4, share: 0.6 } as const
/** Ducks slow down over the last metres, and need some until they are as fast as in the open: 18 metres per second there. */
const DUCKS = { land: 11, leave: 13 } as const
/** They swim a little and rest, so often and for so many seconds. */
const SWIMS = { stops: [2, 4], seconds: [4, 12] } as const

/** Down onto open water along the stream, some swimming, and off again. */
export const mallardVisit = (scene: Scene, places: readonly Place[]): readonly Leg[] | null => {
  const { habitat, random, watcher } = scene
  const walker = WALKERS.mallards
  const first = places[0]!
  const from = withinWorld(first.x + (random() < 0.5 ? -1 : 1) * 50)
  const start = vec3(from, habitat.levelAt(first.x, first.z) + 15, zAt(from, 0))
  if (canSee(watcher, start) && levelDistance(watcher, start) < 40) return null
  let here = first
  const legs: Leg[] = [fly(scene, start, vec3(first.x, habitat.levelAt(first.x, first.z), first.z), { speed: DUCKS.land, voice: 'mallard' }), stay('float', between(random, 2, 5))]
  for (let n = pickCount(random, SWIMS.stops); n > 0; n--) {
    const way = findWay(scene, walker, here, wandering(random() * 6.28, random, 1), between(random, 4, 10))
    if (way.length < 3) continue
    here = way.at(-1)!
    legs.push(move(onGround(scene, walker, way), ...walker.slow), stay('float', between(random, ...SWIMS.seconds), random() < 0.3 ? 'mallard' : undefined))
  }
  const end = vec3(here.x, habitat.levelAt(here.x, here.z), here.z)
  return [...legs, flyAway(scene, end, { speed: DUCKS.leave, voice: 'mallard' })]
}

/** Open water close enough to be seen, for so many ducks next to each other. */
export const pondsInView = (scene: Scene, count: number): readonly (readonly Place[])[] | null => {
  const { watcher, habitat, random } = scene
  const { focus: [usual, most], depth, room } = WALKERS.mallards
  const least = usual * nearness(watcher)
  const isOpen = ({ x, z }: Place): boolean => habitat.depthAt(x, z) > depth && habitat.isFree(x, z, room)
  const middles = Array.from({ length: (2 * POND.search) / POND.step }, (_, n) => watcher.x - POND.search + n * POND.step)
    .filter((x) => pondWeight(x) > POND.share).map((x) => ({ x, z: zAt(x, 0) })).filter((at) => levelDistance(watcher, at) > least && levelDistance(watcher, at) < most && isOpen(at))
  if (middles.length === 0) return null
  const middle = pick(random, middles)
  return Array.from({ length: count }, (_, n) => {
    const place = aside(middle, n * 2.4, 0.5 + n * 0.45)
    return [isOpen(place) ? place : middle]
  })
}

const SKY = { out: 165, height: [40, 58], past: [30, 70], calls: 4 } as const
/** Distance between two birds of a formation, backward and sideways, metres. */
const ECHELON = { back: 2.4, side: 1.9 } as const

/** A wedge high above the trees, so many metres per second fast. Returns the legs of every bird; the first one leads and calls. */
export const formation = (scene: Scene, count: number, voice: Voice, speed: number): readonly (readonly Leg[])[] => {
  const { watcher, random, habitat } = scene
  const bearing = sightLine(watcher) + between(random, -0.4, 0.4)
  const over = aside(watcher, bearing, between(random, ...SKY.past))
  const heading = bearing + (random() < 0.5 ? 1 : -1) * between(random, 0.9, 1.9)
  const height = habitat.heightAt(watcher.x, watcher.z) + between(random, ...SKY.height)
  const longArm = random() < 0.5 ? 1 : -1
  return Array.from({ length: count }, (_, n) => {
    // One arm of the wedge is longer than the other, as it mostly is.
    const [rank, side] = n === 0 ? [0, 0] : n % 3 === 0 ? [n / 3, -longArm] : [n - Math.floor(n / 3), longArm]
    const at = (metres: number): Waypoint => {
      const { x, z } = aside(aside(over, heading, metres - rank * ECHELON.back), heading + Math.PI / 2, side * rank * ECHELON.side)
      return { up: UP, at: vec3(x, height + Math.sin(rank * 1.7) * 0.4, z) }
    }
    const cuts = n === 0 ? SKY.calls : 1
    return Array.from({ length: cuts }, (_, k) => move([at(lerp(-SKY.out, SKY.out, k / cuts)), at(lerp(-SKY.out, SKY.out, (k + 1) / cuts))], 'fly', speed, n === 0 ? voice : undefined))
  })
}

const SOARING = { out: 150, distance: [48, 66], height: [28, 40], radius: [12, 17], turns: [2, 4], points: 20, speed: 9 } as const

/** Wide circles in the warm air. */
export const buzzardVisit = (scene: Scene): readonly Leg[] => {
  const { watcher, random, habitat } = scene
  const centre = aside(ahead(watcher, 6), sightLine(watcher) + between(random, -0.4, 0.4), between(random, ...SOARING.distance))
  const height = habitat.heightAt(watcher.x, watcher.z) + between(random, ...SOARING.height)
  const [radius, turns, first] = [between(random, ...SOARING.radius), pickCount(random, SOARING.turns), random() * 6.28]
  const circle = Array.from({ length: turns * SOARING.points + 1 }, (_, n): Waypoint => {
    const angle = first + (n / SOARING.points) * 2 * Math.PI
    // It leans into the turn and drifts with the wind.
    const { x, z } = aside({ x: centre.x + n * 0.25, z: centre.z }, angle, radius)
    return { at: vec3(x, height + n * 0.06, z), up: vec3(-Math.cos(angle) * 0.45, 1, -Math.sin(angle) * 0.45) }
  })
  const [start, end] = [circle[0]!.at, circle.at(-1)!.at]
  const tangent = first + Math.PI / 2
  const far = (from: Vec3, angle: number): Waypoint => ({ up: UP, at: vec3(from.x + Math.cos(angle) * SOARING.out, from.y + 4, from.z + Math.sin(angle) * SOARING.out) })
  return [
    move([far(start, tangent + Math.PI), circle[0]!], 'glide', SOARING.speed), move(circle.slice(0, SOARING.points), 'glide', SOARING.speed, 'buzzard'),
    move(circle.slice(SOARING.points - 1), 'glide', SOARING.speed, 'buzzard'), move([circle.at(-1)!, far(end, tangent)], 'fly', SOARING.speed),
  ]
}
