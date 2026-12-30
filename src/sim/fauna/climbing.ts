import { add, cross, lerp, levelDistance, normalize, quatInverse, rotate, scale, sub, vec3, type Vec3 } from '../../core/math'
import { between, pick } from '../../core/random'
import type { TreePlacement } from '../../world/layout'
import { swellAt } from '../../world/treeFoot'
import { TREE_SHAPES, treeRotation } from '../../world/treeShapes'
import { SPECIES } from '../../world/treeSkeleton'
import { move, stay, UP, type Leg, type Waypoint } from './route'
import { choosiness, nearness } from './trust'
import { aside, findWay, onGround, sightLine, toward, WALKERS, type Place, type Scene } from './walking'
import { ahead, type Watcher } from './watcher'

/** Trunks to climb: a single one, thick enough to hide behind, and bare up to here, metres. */
const CLIMBABLE = { radius: 0.13, bare: 4 } as const
const HIGHEST = 7.5
const CLIMB_SPEED = 1.5
/** Distance between two points on a trunk, and where the way from the trunk to the ground begins, metres. */
const POINT = 0.22
const FOOT = 0.55
/** Paws keep their body so far from the bark. */
const CLEARANCE = 0.012

export const bareHeight = ({ species, scale: size }: TreePlacement): number => Math.min(HIGHEST, SPECIES[species]!.clear * SPECIES[species]!.height * size - 0.3)
export const isClimbable = (tree: TreePlacement): boolean => {
  const { stems, radius } = SPECIES[tree.species]!
  return stems === 1 && radius * tree.scale > CLIMBABLE.radius && bareHeight(tree) > CLIMBABLE.bare
}

/** On the bark, `height` above the foot, on the side that points to `angle`. */
export const onTrunk = (tree: TreePlacement, height: number, angle: number): Waypoint => {
  const { stems, roots } = TREE_SHAPES[tree.species]![tree.shape]!
  const stem = stems[0]!
  const n = Math.max(1, stem.findIndex(({ y }) => y * tree.scale >= height))
  const [a, b] = [stem[n - 1]!, stem[n]!]
  const t = (height / tree.scale - a.y) / (b.y - a.y)
  const turn = treeRotation(tree)
  const axis = normalize(rotate(turn, sub(b, a)))
  const middle = add(vec3(tree.x, tree.y, tree.z), rotate(turn, scale(vec3(lerp(a.x, b.x, t), lerp(a.y, b.y, t), lerp(a.z, b.z, t)), tree.scale)))
  const outward = vec3(Math.cos(angle), 0, Math.sin(angle))
  const up = normalize(cross(cross(axis, outward), axis))
  // The ridges above the roots turn with the tree.
  const side = rotate(quatInverse(turn), up)
  const swell = swellAt({ much: SPECIES[tree.species]!.flare, ridges: roots.filter((root) => root.stem === 0) }, stem[0]!.r, height / tree.scale, Math.atan2(side.z, side.x))
  const radius = lerp(a.r, b.r, t) * tree.scale * swell
  return { at: add(middle, scale(up, radius + CLEARANCE)), up }
}

/** Up or down a trunk and around it at the same time. */
export const spiral = (tree: TreePlacement, from: readonly [height: number, angle: number], to: readonly [height: number, angle: number]): readonly Waypoint[] => {
  const radius = SPECIES[tree.species]!.radius * tree.scale
  const count = Math.max(2, Math.ceil(Math.hypot(to[0] - from[0], (to[1] - from[1]) * radius) / POINT))
  return Array.from({ length: count + 1 }, (_, n) => onTrunk(tree, lerp(from[0], to[0], n / count), lerp(from[1], to[1], n / count)))
}

/** The side of a trunk that the player cannot see. */
export const farSide = (tree: Place, watcher: Pick<Watcher, 'x' | 'z'>): number => toward(watcher, tree)
/** The same angle, less than half a turn away from another one. */
export const nearestTurn = (angle: number, to: number): number => angle + Math.round((to - angle) / (Math.PI * 2)) * Math.PI * 2

/** Ground right at the foot of a trunk. */
const footOf = ({ habitat }: Scene, tree: TreePlacement, angle: number): Waypoint => {
  const { at } = onTrunk(tree, 0.05, angle)
  const { x, z } = aside({ x: at.x, z: at.z }, angle, 0.16)
  return { at: vec3(x, habitat.heightAt(x, z), z), up: normalize(add(UP, vec3(Math.cos(angle) * 0.6, 0, Math.sin(angle) * 0.6))) }
}

export const trunksNear = ({ habitat }: Scene, { x, z }: Place, [least, most]: readonly [number, number]): readonly TreePlacement[] =>
  habitat.trees.between(x - most, x + most).filter((tree) => {
    const distance = levelDistance({ x, z }, tree)
    return distance > least && distance < most && isClimbable(tree)
  })

/** Half of the angle in which the first tree is looked for, radians. */
const IN_VIEW = 0.62
const OTHER_TREE = [2.5, 11] as const

/** Trunks count as obstacles with some room around them: ways begin and end a little further out, metres. */
const CLEAR = 0.5

/** From one place to another, or null if no way leads there. */
export const hopTo = (scene: Scene, from: Place, to: Place): readonly Place[] | null => {
  const close = (at: Place): boolean => levelDistance(at, to) < 0.9
  const way = findWay(scene, WALKERS.squirrel, from, (at) => toward(at, to), levelDistance(from, to) * 1.6 + 2, close)
  return close(way.at(-1)!) ? [...way, to] : null
}

/** The foot of a trunk on the side that somebody comes from or goes to, and a place a little further out. */
export const landingOf = (scene: Scene, tree: TreePlacement, other: Place): { readonly foot: Place; readonly out: Place } => {
  const side = toward(tree, other)
  const foot = footOf(scene, tree, side).at
  return { foot, out: aside(foot, side, CLEAR) }
}

const groundWay = (scene: Scene, a: TreePlacement, b: TreePlacement): readonly Place[] | null => {
  const [start, end] = [landingOf(scene, a, b), landingOf(scene, b, a)]
  const way = hopTo(scene, start.out, end.out)
  return way && [start.foot, ...way, end.foot]
}

/** On the ground in short dashes, with a look around or something to nibble in between. */
export const dashes = (scene: Scene, way: readonly Place[]): readonly Leg[] => {
  const { random } = scene
  const { quick, slow, rest, seconds } = WALKERS.squirrel
  const points = onGround(scene, WALKERS.squirrel, way)
  const legs: Leg[] = []
  for (let at = 0; at < points.length - 1;) {
    const next = Math.min(points.length - 1, at + 3 + Math.floor(random() * 7))
    legs.push(move(points.slice(at, next + 1), ...(random() < 0.7 ? quick : slow)))
    if (next < points.length - 1) legs.push(stay(pick(random, rest), between(random, ...seconds)))
    at = next
  }
  return legs
}

export interface Climbing { readonly legs: readonly Leg[]; /** The trees it climbs. */ readonly trunks: readonly TreePlacement[] }

/** Up the far side of a trunk until it is out of sight. */
export const climbAway = (scene: Scene, tree: TreePlacement, height: number, angle: number): Leg =>
  move(spiral(tree, [height, angle], [Math.min(HIGHEST + 1.5, Math.max(height + 0.8, bareHeight(tree))), nearestTurn(farSide(tree, scene.watcher), angle)]), 'climb', CLIMB_SPEED)

/** One of them. For somebody who sits still it is the nearest of a few. */
const pickNear = ({ watcher, random }: Scene, trees: readonly TreePlacement[]): TreePlacement =>
  Array.from({ length: choosiness(watcher) }, () => pick(random, trees)).reduce((best, tree) => (levelDistance(watcher, tree) < levelDistance(watcher, best) ? tree : best))

/**
 * Down one tree, over the ground and up another one. It appears and disappears behind the trunks. `across`: what it does on the ground, from
 * the foot of the first one to the foot of the second one. Both are given with the place that it goes to or comes from.
 */
export const fromTreeToTree = (scene: Scene, [first, goal]: readonly [TreePlacement, Place], [second, from]: readonly [TreePlacement, Place], across: () => readonly Leg[]): Climbing => {
  const { watcher, random } = scene
  const [hidden, down, up] = [farSide(first, watcher), toward(first, goal), toward(second, from)]
  const [start, landing] = [nearestTurn(hidden, down), down]
  const halfway = between(random, 1.6, 2.8)
  const legs = [
    move(spiral(first, [bareHeight(first), start], [halfway, lerp(start, landing, 0.8)]), 'climb', CLIMB_SPEED),
    stay('cling', between(random, 0.8, 3)),
    move([...spiral(first, [halfway, lerp(start, landing, 0.8)], [FOOT, landing]), footOf(scene, first, landing)], 'climb', CLIMB_SPEED),
    ...across(),
    move([footOf(scene, second, up), ...spiral(second, [FOOT, up], [halfway, up + 0.5])], 'climb', CLIMB_SPEED),
    ...(random() < 0.5 ? [stay('cling', between(random, 0.8, 2.5))] : []),
    climbAway(scene, second, halfway, up + 0.5),
  ]
  return { legs, trunks: [first, second] }
}

export const squirrelVisit = (scene: Scene): Climbing | null => {
  const { watcher } = scene
  const there = ahead(watcher, 3)
  const [usual, most] = WALKERS.squirrel.focus
  const least = usual * nearness(watcher)
  const inView = trunksNear(scene, there, [least, most]).filter((tree) =>
    levelDistance(watcher, tree) > least && Math.abs(nearestTurn(toward(there, tree), sightLine(watcher)) - sightLine(watcher)) < IN_VIEW)
  if (inView.length === 0) return null
  const first = pickNear(scene, inView)
  const others = trunksNear(scene, first, OTHER_TREE)
  if (others.length === 0) return null
  const second = pickNear(scene, others)
  const way = groundWay(scene, first, second)
  return way && fromTreeToTree(scene, [first, second], [second, first], () => dashes(scene, way))
}

/** Seen from here the trunk is in between. */
export const isBehindTrunk = (watcher: Watcher, at: Vec3, up: Vec3): boolean =>
  Math.abs(up.y) < 0.5 && up.x * (watcher.x - at.x) + up.z * (watcher.z - at.z) < -0.3 * levelDistance(watcher, at)

/** One leap from the foot of a trunk, metres. */
const AT_FOOT = 0.9

/** To the nearest trunk and up, or null if no way leads to it. */
export const escapeUpTree = (scene: Scene, from: Place): Climbing | null => {
  const { watcher } = scene
  const trees = trunksNear(scene, from, [0.4, 14]).toSorted((a, b) => levelDistance(from, a) - levelDistance(from, b))
  // Not past the feet of the player.
  const trunk = trees.find((tree) => levelDistance(watcher, tree) > levelDistance(from, tree) * 0.8)
  if (!trunk) return null
  const side = toward(trunk, from)
  const foot = footOf(scene, trunk, side)
  // Who flees goes straight up a slope, as in `runAway`.
  const walker = { ...WALKERS.squirrel, shy: 0, room: 0.02, easy: WALKERS.squirrel.steep }
  const way = findWay(scene, walker, from, (at) => toward(at, foot.at), levelDistance(from, foot.at) * 1.5 + 1, (at) => levelDistance(at, foot.at) < AT_FOOT)
  if (levelDistance(way.at(-1)!, foot.at) >= AT_FOOT) return null
  const run = levelDistance(from, foot.at) > 0.05 ? [move(onGround(scene, walker, [...way, foot.at]), ...walker.flight)] : []
  return { trunks: [trunk], legs: [...run, move([foot, ...spiral(trunk, [FOOT, side], [1.5, side + 0.4])], 'climb', CLIMB_SPEED * 1.6), climbAway(scene, trunk, 1.5, side + 0.4)] }
}
