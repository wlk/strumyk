import { add, clamp, distance, dot, length, lerp, lerp3, minimumJerk, normalize, quatMix, rotate, scale, sub, vec3, type Vec3 } from '../core/math'
import type { Item, PhysicsWorld } from '../physics/physicsWorld'
import { poseOf } from '../physics/touching'
import { placeOn } from './alongWood'
import { onThing, type Grasp } from './grasp'
import type { Grips } from './grips'
import type { View } from './hands'
import { aheadOf } from './head'
import type { Prop } from './propping'
import { gripsOnWood, turnedPull, type Lifting, type Pull } from './pulling'
import type { BonePose } from './skeleton'
import { bendTo, shouldersOf, withRoom, yawOf } from './stoop'

/** A stick is pushed into the soil in a moment, a branch is walked up like a ladder: seconds, and more of them for every metre that its middle moves. */
const SECONDS = { stick: { least: 0.5, perMetre: 0.35 }, branch: { least: 1, perMetre: 0.4 }, most: 2 } as const
/** The body goes down to a short stick in the soil, and is there a little before the hand: seconds, and share of the way. */
const BENDING = { least: 0.3, perMetre: 0.9, leads: 0.92 } as const
/** Half the distance between the hands on a branch, metres. */
const APART = 0.12
/** Where the hands end up on it, seen from the shoulders, metres. They look for that place this often along the wood, and stay so far away from its ends. */
const HANDS = { ahead: 0.35, below: 0.1, step: 0.05, end: 0.2 } as const
/** Whoever walks away from it lets go of it: from the shoulders to the wood, metres. */
const LEFT_BEHIND = 2.2

const FROM_ABOVE = { left: null, right: null } as const

/** Hands on a stick stay where they are. On a branch they go along it, from one place to another, metres from its middle. */
interface OnBranch { readonly type: 'branch'; readonly pull: Pull; readonly from: number; readonly to: number }
type Hold = { readonly type: 'stick'; readonly grasp: Grasp } | OnBranch

/** Wood on its way from the hands to where it will stand. */
export interface Raising {
  readonly item: Item
  readonly from: BonePose
  readonly to: Prop
  readonly hold: Hold
  readonly time: number
  readonly seconds: number
}

/** The place on a branch where hands are most comfortable when it stands. */
const handsOn = ({ shape, scale: size }: Item, { position, rotation }: Prop, view: View): number => {
  if (shape.kind === 'rock') return 0
  const nodes = shape.limbs[0]!
  const [least, most] = [nodes[0]!.x * size + HANDS.end, nodes.at(-1)!.x * size - HANDS.end]
  const wished = add(shouldersOf(view).middle, add(scale(aheadOf(yawOf(view)), HANDS.ahead), vec3(0, -HANDS.below, 0)))
  const far = (x: number): number => distance(add(position, rotate(rotation, placeOn(shape, size, x).middle)), wished)
  const places = Array.from({ length: Math.max(1, Math.ceil((most - least) / HANDS.step)) }, (_, n) => least + n * HANDS.step)
  return places.reduce((best, x) => (far(x) < far(best) ? x : best))
}

/** `bend`: how far the body goes down for it, metres. */
const secondsFor = ({ kind }: Item, from: BonePose, to: Prop, bend: number): number => {
  const { least, perMetre } = kind === 'branch' ? SECONDS.branch : SECONDS.stick
  return Math.min(SECONDS.most, Math.max(least + perMetre * distance(to.position, from.position), BENDING.least + BENDING.perMetre * bend))
}

/** Begin with a stick in the hand (`grasp`) or a branch in both (`pull`). */
export const beginRaising = (item: Item, to: Prop, held: Grasp | Pull, view: View): Raising => {
  const from = poseOf(item)
  const hold: Hold = typeof held === 'function' ? { type: 'stick', grasp: held } : { type: 'branch', pull: held, from: held.middle.x, to: handsOn(item, to, view) }
  const raising = { item, from, to, hold, time: 0, seconds: 1 }
  return { ...raising, seconds: secondsFor(item, from, to, length(bendTo(view, gripsRaising({ ...raising, time: 1 }, to, view, 0)))) }
}

export const isRaised = ({ time, seconds }: Raising): boolean => time >= seconds
/** The player has gone away from it. */
export const isLeft = ({ item }: Raising, view: View): boolean => distance(gripPoint(item, view), shouldersOf(view).middle) > LEFT_BEHIND
/** The point of the wood that is closest to the shoulders. */
const gripPoint = ({ shape, scale: size, body }: Item, view: View): Vec3 => {
  if (shape.kind === 'rock') return body.translation()
  const [a, b] = [shape.limbs[0]![0]!, shape.limbs[0]!.at(-1)!].map((end) => add(body.translation(), rotate(body.rotation(), scale(end, size)))) as [Vec3, Vec3]
  const way = sub(b, a)
  return add(a, scale(way, clamp(dot(sub(shouldersOf(view).middle, a), way) / dot(way, way), 0, 1)))
}

/** Where the wood is: its foot goes straight to its place while the rest turns up around it. */
export const raisedAt = ({ from, to, time, seconds }: Raising): BonePose => {
  const share = minimumJerk(time / seconds)
  const rotation = quatMix(from.rotation, to.rotation, share)
  const [start, end] = [from, to].map(({ position, rotation: turn }) => add(position, rotate(turn, to.foot))) as [Vec3, Vec3]
  return { position: sub(lerp3(start, end, share), rotate(rotation, to.foot)), rotation }
}

/** The place on a branch that the hands have reached after this share of the time. */
const pullAt = ({ shape, scale: size }: Item, { pull, from, to }: OnBranch, share: number): Pull => {
  if (shape.kind === 'rock') return pull
  const x = lerp(from, to, minimumJerk(share))
  const [behind, ahead] = [placeOn(shape, size, x - APART), placeOn(shape, size, x + APART)]
  return { ...pull, behind, ahead, middle: lerp3(behind.middle, ahead.middle, 0.5), axis: normalize(sub(ahead.middle, behind.middle)) }
}

/** The hands on the wood, wherever that is at the moment. */
export const gripsRaising = ({ item, hold, time, seconds }: Raising, at: BonePose, view: View, twist: number): Grips => {
  if (hold.type === 'stick') return onThing(hold.grasp(1), at)
  return gripsOnWood(pullAt(item, hold, time / seconds), at, view, twist)
}

/** One step further. On a branch the hands turn around, and slide to where it is easy to hold: it stands more and more upright. */
export const raiseOn = (before: Raising, view: View, lifting: Lifting, dt: number): Raising => {
  const { item, hold } = before
  const now = { ...before, time: before.time + dt }
  if (hold.type === 'stick') return now
  const pull = pullAt(item, hold, now.time / now.seconds)
  return { ...now, hold: { ...hold, pull: turnedPull({ ...pull, hanging: { ...pull.hanging, share: 1 } }, item, view, lifting, dt) } }
}

/** How far the body bends for it: evenly down to where the hand lets go of a stick, or after both hands on a branch. */
export const bendRaising = (world: PhysicsWorld, raising: Raising, view: View, twist: number): Vec3 => {
  const { hold, to, time, seconds } = raising
  // The palms slide around the wood within a moment. The body does not follow that, or the head would jerk.
  const reached = hold.type === 'stick' ? raising : { ...raising, hold: { ...hold, pull: { ...hold.pull, palms: FROM_ABOVE } } }
  const bendFor = (at: BonePose): Vec3 => withRoom(world, view.eye, bendTo(view, gripsRaising(reached, at, view, twist)))
  return hold.type === 'stick' ? scale(bendFor(to), minimumJerk(time / seconds / BENDING.leads)) : bendFor(raisedAt(raising))
}
