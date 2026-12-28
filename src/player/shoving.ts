import { add, clamp, clamp01, dot, ease, length, lerp, lerp3, minimumJerk, quatInverse, rotate, scale, smoothstep, sub, vec3, type Vec3 } from '../core/math'
import type { Item, PhysicsWorld } from '../physics/physicsWorld'
import { gripsOnBoulder, gripsOnRock } from './againstRock'
import { onThing } from './grasp'
import type { Grips } from './grips'
import type { View } from './hands'
import { aheadOf } from './head'
import { poseOf } from './pickUp'
import { canMove, letGoOf, pushOn, STRENGTH } from './pushForce'
import { SIDES, type BonePose } from './skeleton'
import { FIXED } from './still'
import { levelEyes, shouldersOf, withRoom, yawOf } from './stoop'

const NOT_BENT = vec3(0, 0, 0)
/** Until the hands are on the rock, seconds, and more for every metre that the body goes down. `again`: they move on a rock that has turned. */
const REACH = { least: 0.25, perMetre: 0.22, again: 0.28 } as const
/** The body follows a rock that moves, per second. */
const FOLLOWING = 14
/**
 * Whoever pushes is low behind the rock with the arms nearly straight, and leans into it: the shoulders are at most so far above the hands,
 * and so far from them. The body goes no further ahead of the feet, and hardly behind them. Metres.
 */
const ARMS = { above: 0.34, long: 0.52, ahead: 0.72, back: 0.12 } as const
/** The feet stay so far `behind` the hands, metres. They go as fast as the rock, and faster for every metre that is missing, 1/s, but no faster than this, m/s. */
const FEET = { behind: 0.86, rate: 4, fastest: 1, still: 0.05 } as const
/** Hands that are further from the feet than this push less and less, up to where they do not reach any more, metres. */
const STRETCHED = { from: 1, to: 1.25 } as const
/** Nobody pushes what is further from the feet than this or what they do not look at any more: metres, cosine of the angle. */
const LET_GO = { far: 1.75, facing: 0.35 } as const
/** The hands take hold anew when the rock has turned this far below them, as the cosine: to the side, which bends the wrists, or over. */
const TURNED = { aside: 0.92, over: 0.8 } as const
/** The force comes up over so many seconds: first the body leans into it, then the rock breaks loose. */
const LEANING = 0.55
/** Strength comes and goes, all the more the harder it is: times per second, share of the strength, and how far the body goes along, metres. */
const HEAVES = { rate: 0.95, strength: 0.12, ahead: 0.035, down: 0.012 } as const
/** Muscles at their limit tremble: times per second, and metres. */
const TREMBLE = { rates: [8.7, 11.3], ahead: 0.0016, aside: 0.0012, from: 0.45 } as const
/** The body feels how hard it is within a moment, per second. */
const FEELS = 7
/** Slower than this a rock does not move, m/s. */
const STUCK = 0.03

/** What is to be pushed: a loose rock, or one that belongs to the ground. */
export type Pushable = Item | 'boulder'

/** Somebody who pushes at a rock, with the hands or with a boot. */
export interface Effort {
  /** Null for a rock that belongs to the ground. */
  readonly item: Item | null
  /** Seconds since the body leans into it. */
  readonly leaning: number
  /** 0..1: how much of the strength it takes. */
  readonly strain: number
  /** For how long it has not moved although somebody pushes as hard as they can, seconds. */
  readonly stuck: number
}

/** Somebody who leans against a rock with both hands. */
export interface Shoving extends Effort {
  /** Hands on the rock, direction of the push and upward: all of them seen from the rock, as it was when they took hold of it. */
  readonly grips: Grips
  readonly into: Vec3
  readonly up: Vec3
  /** Seconds since the hands set out, and how long they take. `again`: only the hands do, and the body is down there already. */
  readonly time: number
  readonly reaching: number
  readonly again: boolean
  readonly bend: Vec3
  /** What the feet stand for: how far the body will be bent. */
  readonly goal: Vec3
}

const flatTo = (from: Vec3, to: Vec3, yaw: number): Vec3 => {
  const [x, z] = [to.x - from.x, to.z - from.z]
  const far = Math.hypot(x, z)
  return far < 1e-3 ? aheadOf(yaw) : vec3(x / far, 0, z / far)
}
const placeOf = (item: Item | null): BonePose => (item ? poseOf(item) : FIXED)
/** The rock is pushed away from the body, wherever the eyes look. */
const directionOf = (item: Item | null, view: View): Vec3 => (item ? flatTo(levelEyes(view), item.body.worldCom(), yawOf(view)) : aheadOf(yawOf(view)))
const middleOf = (grips: Grips): Vec3 => {
  const used = SIDES.flatMap((side) => grips[side] ?? [])
  return scale(used.reduce((sum, { position }) => add(sum, position), NOT_BENT), 1 / Math.max(1, used.length))
}
export const handsOnRock = ({ grips, item }: Shoving, at: BonePose = placeOf(item)): Grips => onThing(grips, at)

const holdAt = (world: PhysicsWorld, item: Item | null, view: View, feet: number): Pick<Shoving, 'grips' | 'into' | 'up'> | null => {
  const [ahead, turn] = [directionOf(item, view), placeOf(item).rotation]
  const { x, z } = levelEyes(view)
  const grips = item?.shape.kind === 'rock' ? gripsOnRock(item.shape, item.scale, turn, ahead) : gripsOnBoulder(world, vec3(x, feet, z), ahead)
  const back = quatInverse(turn)
  return grips && { grips, into: rotate(back, ahead), up: rotate(back, vec3(0, 1, 0)) }
}

/** Whether a rock that belongs to the ground is in front of both hands. `feet`: the height that somebody stands at. */
export const isBoulderAhead = (world: PhysicsWorld, view: View, feet: number): boolean => holdAt(world, null, view, feet) !== null

/** `feet`: the height that somebody stands at. Null if hands cannot push there. */
export const beginShoving = (world: PhysicsWorld, rock: Pushable, view: View, feet: number): Shoving | null => {
  const item = rock === 'boulder' ? null : rock
  const hold = holdAt(world, item, view, feet)
  return hold && { ...hold, item, time: 0, reaching: 0, again: false, leaning: 0, bend: NOT_BENT, goal: NOT_BENT, strain: 0, stuck: 0 }
}

/** Low behind the hands, with nearly straight arms that point ahead. Whoever is too close goes down in front of the rock. */
const bendBehind = (view: View, grips: Grips): Vec3 => {
  const shoulders = shouldersOf(view)
  const used = SIDES.filter((side) => grips[side])
  const from = scale(used.reduce((sum, side) => add(sum, shoulders[side]), NOT_BENT), 1 / Math.max(1, used.length))
  const way = sub(middleOf(grips), from)
  const above = clamp(-way.y, 0, ARMS.above)
  const far = Math.hypot(way.x, way.z)
  const ahead = clamp(far - Math.sqrt(ARMS.long ** 2 - above ** 2), -ARMS.back, ARMS.ahead) / Math.max(1e-6, far)
  return vec3(way.x * ahead, Math.min(0, way.y + above), way.z * ahead)
}

/** How far the hands are on their way to the rock, 0..1, `ago` seconds earlier. */
export const reachedRock = ({ time, reaching }: Shoving, ago = 0): number => clamp01((time - ago) / Math.max(1e-6, reaching))
const farFrom = (view: View, grips: Grips): number => {
  const [{ x, z }, middle] = [levelEyes(view), middleOf(grips)]
  return Math.hypot(middle.x - x, middle.z - z)
}
/** Whether somebody who is here and looks in this direction leaves the rock alone: it is too far away, or no longer in front of them. */
export const isOutOfReach = ({ x, z }: Vec3, yaw: number, at: Vec3, ahead: Vec3): boolean =>
  Math.hypot(at.x - x, at.z - z) > LET_GO.far || dot(ahead, aheadOf(yaw)) < LET_GO.facing
const hasTurned = ({ item, into, up }: Shoving, ahead: Vec3): boolean => {
  const { rotation } = placeOf(item)
  return dot(rotate(rotation, into), ahead) < TURNED.aside || rotate(rotation, up).y < TURNED.over
}

/** -1..1 */
const wave = (rate: number, time: number): number => Math.sin(time * rate * 2 * Math.PI)
/** The share of the strength that is there at this moment. */
export const heaving = (leaning: number): number => 1 - HEAVES.strength * (0.5 - 0.5 * wave(HEAVES.rate, leaning))
/** What a body does that pushes with all its strength: it heaves, and it trembles. */
export const strained = ({ strain, leaning }: Effort, ahead: Vec3): Vec3 => {
  const [heave, limit] = [strain * wave(HEAVES.rate, leaning), smoothstep(TREMBLE.from, 1, strain)]
  const along = heave * HEAVES.ahead + limit * TREMBLE.ahead * wave(TREMBLE.rates[0], leaning)
  const aside = limit * TREMBLE.aside * wave(TREMBLE.rates[1], leaning)
  return vec3(ahead.x * along - ahead.z * aside, heave * -HEAVES.down + aside, ahead.z * along + ahead.x * aside)
}

/** Pushes the rock. Returns the force that it takes, as a share of the strength. */
const push = (shoving: Shoving, view: View, ahead: Vec3, dt: number): number => {
  const { item, into, up, leaning } = shoving
  const lean = smoothstep(0, LEANING, leaning)
  if (!item || item.shape.kind !== 'rock' || !canMove(item.mass)) return lean
  const reach = 1 - smoothstep(STRETCHED.from, STRETCHED.to, farFrom(view, handsOnRock(shoving)))
  return pushOn(item, { ahead, into, up, strength: STRENGTH.most * lean * heaving(leaning), reach, half: item.shape.radii.y * item.scale }, dt) / STRENGTH.most
}

const speedOf = (item: Item | null): number => { const v = item?.body.linvel(); return v ? Math.hypot(v.x, v.z) : 0 }
/** Hands that were on the rock stop it. One that they could not move sleeps on. */
export const endShoving = ({ item, leaning }: Shoving): void => { if (item && leaning > 0 && canMove(item.mass)) letGoOf(item) }

/** One step further, `isWaiting` while the hands have to finish something else first. Null when the rock is out of reach, or behind the back. */
export const shoveOn = (world: PhysicsWorld, before: Shoving, view: View, isWaiting: boolean, dt: number): Shoving | null => {
  const { item } = before
  const [ahead, grips] = [directionOf(item, view), handsOnRock(before)]
  if ((item && !(item.body.isEnabled() && item.body.isDynamic())) || isOutOfReach(levelEyes(view), yawOf(view), item?.body.translation() ?? middleOf(grips), item ? ahead : before.into)) return null
  if (item && reachedRock(before) === 1 && hasTurned(before, ahead)) {
    const hold = holdAt(world, item, view, 0)
    return hold && { ...before, ...hold, time: 0, reaching: REACH.again, again: true }
  }
  const goal = withRoom(world, view.eye, bendBehind(view, grips))
  const reaching = before.reaching || REACH.least + REACH.perMetre * length(goal)
  const time = before.time + (isWaiting ? 0 : dt)
  const isThere = time >= reaching
  const leaning = before.leaning + (isThere ? dt : 0)
  const force = isThere ? push({ ...before, leaning }, view, ahead, dt) : 0
  const strain = lerp(before.strain, force, ease(FEELS, dt))
  const down = isThere || before.again ? lerp3(before.bend, goal, before.leaning > 0 ? ease(FOLLOWING, dt) : 1) : scale(goal, minimumJerk(time / reaching))
  return { ...before, time, reaching, leaning, strain, goal, bend: down, stuck: leaning > LEANING && speedOf(item) < STUCK ? before.stuck + dt : 0 }
}

/** How far the body is bent, with all that the strain does to it. */
export const bentAgainst = (shoving: Shoving, view: View): Vec3 => add(shoving.bend, strained(shoving, directionOf(shoving.item, view)))
/**
 * How fast the feet have to go to stay behind the rock, in the direction of the view, m/s. They walk around it if the player looks
 * elsewhere, but nobody steps back for it.
 */
export const paceBehind = (shoving: Shoving, view: View): Vec3 => {
  const [ahead, middle, { x, z }] = [aheadOf(yawOf(view)), middleOf(handsOnRock(shoving)), levelEyes(view)]
  const rock = shoving.item && shoving.leaning > 0 ? shoving.item.body.linvel() : NOT_BENT
  const missing = vec3(middle.x - ahead.x * FEET.behind - x, 0, middle.z - ahead.z * FEET.behind - z)
  const pace = add(scale(missing, FEET.rate), scale(ahead, Math.max(0, rock.x * ahead.x + rock.z * ahead.z)))
  const forward = add(pace, scale(ahead, Math.max(0, -dot(pace, ahead))))
  const speed = length(forward)
  return speed < FEET.still ? NOT_BENT : scale(forward, Math.min(1, FEET.fastest / speed))
}
