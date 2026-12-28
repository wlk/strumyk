import RAPIER from '@dimforge/rapier3d-compat'
import { add, dot, length, normalize, quatBetween, quatFromAxis, quatFromYaw, quatMultiply, rotate, scale, sub, vec3, type Quat, type Vec3 } from '../core/math'
import { FILTER, type Item, type PhysicsWorld } from '../physics/physicsWorld'
import { restsOn } from '../physics/support'
import { touchedByThing, woodProbe, type GroundHeight, type Pose } from '../physics/touching'
import type { WoodShape } from '../world/shapes'
import type { View } from './hands'
import { levelEyes } from './stoop'

/** The way of the upper end: from leaning toward the player over upright to nearly lying, degrees from the vertical. */
const SWEEP = { from: -30, to: 68, step: 2.5, halvings: 6 } as const
/** Twigs get in the way: then people turn the wood around its own length until it lies well, the shortest way first. Degrees. */
const ROLLS = [0, 40, -40, 80, -80, 120, -120, 180] as const
/** People also shift the upper end sideways until it finds something: nobody has to look exactly at a thin trunk. Degrees to the left. */
const SHIFTS = [0, 4, -4, 8, -8, 12, -12] as const
/** A stick in the soil is only leaned if it meets something before this, or else it stands upright, a little aslant. Degrees. */
const UPRIGHT = { until: 50, aslant: 4 } as const
/** The foot goes this deep into the soil, metres. */
const SUNK = { stick: 0.08, branch: 0.12 } as const
/** Leaves and stones beside the foot do not matter: only what the wood meets further up, metres. */
const BESIDE_FOOT = 0.25
/** Room between the wood and what it leans on, metres: less than anybody sees. */
const GAP = 0.004
/** How far ahead the foot can be set down, metres: from the eyes along the view, and over the ground from the feet. */
const REACH = { sight: 2.6, least: 0.45, most: 1.6, usual: 1.1 } as const
/** Whoever looks at a trunk wants to lean the wood on it: its foot is set back by this share of its length. */
const SET_BACK = 0.36
/** No eyes are higher above what they stand on, metres. */
const STANDING = 2.4
/** Surfaces that face up more than this carry a foot: y of the normal. */
const LEVEL = 0.6
/** Most wood ends up leaning away from the player by about this much: along the ground for every metre up. */
const LEANING = 0.6
const UP = vec3(0, 1, 0)
const DOWN = vec3(0, -1, 0)

/** How wood stands or leans, and its lower end, seen from the wood. */
export interface Prop extends Pose { readonly foot: Vec3 }
/** Crooked wood with twigs reaches this far to both sides, metres. */
const SIDEWAYS = 0.4
/** Why wood cannot be stood up: nothing to lean on, or no room. */
export type NoProp = 'noHold' | 'noRoom'
export const isPropable = ({ kind }: Item): boolean => kind === 'stick' || kind === 'branch'

const aheadOf = ({ direction }: View): Vec3 => normalize(vec3(direction.x, 0, direction.z))
const inRadians = (degrees: number): number => (degrees * Math.PI) / 180

interface Foot { readonly at: Vec3; readonly isSoil: boolean }
/** What the foot would stand on at this place, looked for from a little above. */
const footBelow = (world: PhysicsWorld, at: Vec3): Foot | null => {
  const hit = world.castRay(add(at, vec3(0, 0.5, 0)), DOWN, 1.6, FILTER.solid)
  return hit && hit.normal.y > LEVEL ? { at: hit.point, isSoil: hit.owner.type === 'ground' } : null
}

/** Below the eyes of somebody who holds the head level. */
const feetOf = (world: PhysicsWorld, view: View, ground: GroundHeight): Vec3 => {
  const eyes = levelEyes(view)
  return world.castRay(eyes, DOWN, STANDING, FILTER.boots)?.point ?? vec3(eyes.x, ground(eyes.x, eyes.z), eyes.z)
}

/** Where the player means to set down the lower end. */
const footFor = (world: PhysicsWorld, view: View, feet: Vec3, long: number): Foot | null => {
  const ahead = aheadOf(view)
  const hit = world.castRay(view.eye, view.direction, REACH.sight, FILTER.solid)
  const far = hit ? dot(sub(hit.point, feet), ahead) : REACH.usual
  if (hit && hit.normal.y > LEVEL && far >= REACH.least && far <= REACH.most) return { at: hit.point, isSoil: hit.owner.type === 'ground' }
  const back = hit && hit.normal.y <= LEVEL ? long * SET_BACK : 0
  const at = add(feet, scale(ahead, Math.min(REACH.most, Math.max(REACH.least, far - back))))
  return footBelow(world, vec3(at.x, hit && back === 0 ? hit.point.y : feet.y, at.z))
}

/** The two ends of the wood in its own space, the lower one first: that which has to be turned least to get there. */
const endsOf = ({ limbs }: WoodShape, size: number, { rotation }: Pose, ahead: Vec3): readonly [foot: Vec3, top: Vec3] => {
  const main = limbs[0]!
  const [first, last] = [scale(main[0]!, size), scale(main.at(-1)!, size)]
  return dot(rotate(rotation, sub(last, first)), add(UP, scale(ahead, LEANING))) >= 0 ? [first, last] : [last, first]
}

/** Wood that stands on a place and points in a direction, turned from how it is held by the shortest way. */
const standing = (foot: Vec3, top: Vec3, held: Quat, at: Vec3, up: Vec3): Prop => {
  const rotation = quatMultiply(quatBetween(rotate(held, normalize(sub(top, foot))), up), held)
  return { position: sub(at, rotate(rotation, foot)), rotation, foot }
}

/** Whether the wood would be inside of something there, further up than its foot. */
const isBlocked = (world: PhysicsWorld, item: Item, shape: WoodShape, { position, rotation }: Pose, foot: Vec3, ground: GroundHeight): boolean =>
  shape.capsules.some(({ a, b, radius }) => {
    const [p, q] = [a, b].map((end) => add(position, rotate(rotation, scale(end, item.scale)))) as [Vec3, Vec3]
    const [near, far] = length(sub(p, foot)) < length(sub(q, foot)) ? [p, q] : [q, p]
    const [within, long] = [length(sub(near, foot)), length(sub(far, near))]
    if (within + long < BESIDE_FOOT) return false
    const from = within < BESIDE_FOOT ? add(near, scale(sub(far, near), (BESIDE_FOOT - within) / long)) : near
    const thick = radius * item.scale + GAP
    if (far.y - thick < ground(far.x, far.z)) return true
    const probe = woodProbe(from, far, thick)
    return world.rapier.intersectionWithShape(probe.at, probe.turn, probe.shape, undefined, FILTER.world, undefined, item.body) !== null
  })

/** Whether there is anything at all to lean on in this direction. To find out exactly takes a hundred times as long. */
const hasSomething = (world: PhysicsWorld, item: Item, foot: Vec3, way: Vec3, long: number): boolean => {
  const box = new RAPIER.Cuboid(SIDEWAYS, long / 2, long / 2)
  const at = add(foot, add(scale(way, long / 2), scale(UP, long / 2)))
  let isThere = false
  world.rapier.intersectionsWithShape(at, quatFromYaw(Math.atan2(-way.x, -way.z)), box, ({ handle }) => {
    isThere = world.ownerOf(handle).type !== 'ground'
    return !isThere
  }, undefined, FILTER.world, undefined, item.body)
  return isThere
}

/** What is asked about one way to stand wood up. */
interface Trial {
  readonly poseAt: (degrees: number) => Prop
  readonly isFree: (degrees: number) => boolean
  readonly foot: Foot
}

/** Tilts wood until it meets something. `free`: how far it can go without that, or null if there is no room for it at all. */
const tilted = (isFree: (degrees: number) => boolean): { readonly free: number | null; readonly isMet: boolean } => {
  let free: number | null = null
  let met: number | null = null
  for (let tilt: number = SWEEP.from; tilt <= SWEEP.to && met === null; tilt += SWEEP.step) {
    if (isFree(tilt)) free = tilt
    else if (free !== null) met = tilt
  }
  if (free === null || met === null) return { free, isMet: false }
  for (let n = 0; n < SWEEP.halvings; n++) {
    const middle: number = (free + met) / 2
    if (isFree(middle)) free = middle
    else met = middle
  }
  return { free, isMet: true }
}

const tryIt = (world: PhysicsWorld, item: Item, { poseAt, isFree, foot }: Trial, ground: GroundHeight): Prop | NoProp => {
  const { free, isMet } = tilted(isFree)
  if (free === null) return 'noRoom'
  const standsAlone = item.kind === 'stick' && foot.isSoil
  if (isMet && !(standsAlone && free > UPRIGHT.until)) {
    const pose = poseAt(free)
    if (standsAlone && free < UPRIGHT.aslant) return pose
    const points = [foot.at, ...touchedByThing(world, item, ground, () => null, pose).map(({ at }) => at)]
    if (restsOn(add(pose.position, rotate(pose.rotation, item.body.localCom())), points)) return pose
  }
  return standsAlone && isFree(UPRIGHT.aslant) ? poseAt(UPRIGHT.aslant) : 'noHold'
}

/**
 * Where a stick or a branch comes to stand that is set down with its foot where the player looks, and then tilted away from
 * them until it meets something. A stick that meets nothing stands in the soil by itself.
 */
export const propOf = (world: PhysicsWorld, item: Item, held: Pose, view: View, ground: GroundHeight): Prop | NoProp => {
  const { shape } = item
  if (shape.kind === 'rock' || !isPropable(item)) return 'noHold'
  const ahead = aheadOf(view)
  const [low, high] = endsOf(shape, item.scale, held, ahead)
  const foot = footFor(world, view, feetOf(world, view, ground), length(sub(high, low)))
  if (!foot) return 'noRoom'
  const sunk = foot.isSoil ? SUNK[item.kind as keyof typeof SUNK] : 0
  const along = normalize(sub(high, low))
  let problem: NoProp = 'noRoom'
  // A stick that finds nothing ahead stands by itself.
  for (const shift of item.kind === 'stick' ? SHIFTS.slice(0, 1) : SHIFTS) {
    const way = rotate(quatFromYaw(inRadians(shift)), ahead)
    if (item.kind === 'branch' && !hasSomething(world, item, foot.at, way, length(sub(high, low)))) {
      problem = 'noHold'
      continue
    }
    for (const degrees of ROLLS) {
      const rolled = quatMultiply(held.rotation, quatFromAxis(along, inRadians(degrees)))
      const poseAt = (tilt: number): Prop => {
        const up = add(scale(UP, Math.cos(inRadians(tilt))), scale(way, Math.sin(inRadians(tilt))))
        return standing(low, high, rolled, sub(foot.at, scale(up, sunk)), up)
      }
      const found = tryIt(world, item, { poseAt, foot, isFree: (tilt) => !isBlocked(world, item, shape, poseAt(tilt), foot.at, ground) }, ground)
      if (typeof found !== 'string') return found
      if (found === 'noHold') problem = found
    }
  }
  return problem
}
