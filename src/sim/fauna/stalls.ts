import type { Look } from '../../config/fauna'
import { levelDistance } from '../../core/math'
import { between, type Random } from '../../core/random'
import { FEEDER, HIDE, TRAY } from '../../world/feeder/place'
import { localOf, placeIn } from '../../world/site'
import type { Rest } from './route'
import { aside, toward, type Place } from './walking'

/** Where animals stand at the feeder, and how they turn away from it. Angles run from +x to +z, lengths are metres. */

/** Where the middle of somebody is, and which way it looks. */
export interface Standing { readonly at: Place; readonly heading: number }
/** Somebody who eats, from the tray or from the ground. `half`: half of the length of its trunk. */
export interface Stall extends Standing { readonly rest: Extract<Rest, 'feed' | 'graze'>; readonly half: number }

/**
 * How far ahead of its middle the muzzle is, half of the length of its trunk, the room that it needs to both sides close to the tray, and the
 * radius of the bend in which it turns away: metres at scale 1. Those that are too low to look over the rim eat what fell to the ground.
 */
interface Body { readonly ahead: number; readonly half: number; readonly room: number; readonly bend: number; readonly isTall: boolean }
const ROE: Body = { ahead: 0.8, half: 0.5, room: 0.25, bend: 0.6, isTall: true }
const BOAR: Body = { ahead: 0.98, half: 0.6, room: 0.3, bend: 0.6, isTall: true }
/** A hare, a piglet, and whoever is as small. */
const SMALL: Body = { ahead: 0.33, half: 0.2, room: 0.12, bend: 0.25, isTall: false }
const BODIES: Readonly<Partial<Record<Look, Body>>> = {
  roeBuck: ROE, roeDoe: ROE, roeWinter: ROE, fawn: { ...ROE, ahead: 0.75 }, boar: BOAR, boarYoung: { ...BOAR, isTall: false },
}
const bodyOf = (look: Look): Body => BODIES[look] ?? SMALL
export const isTall = (look: Look): boolean => bodyOf(look).isTall
/** The room and the bend of one of this size. */
export const measuresOf = (look: Look, scale: number): { readonly room: number; readonly radius: number } => {
  const { room, bend } = bodyOf(look)
  const size = Math.min(1, scale)
  return { room: room * size, radius: bend * size }
}

/** What carries the tray sticks out at its ends, metres. */
const ENDS = TRAY.halfA + 0.08
/**
 * One place on each side of the tray. The long side that people see from the hide comes first, and the one behind the hay last: `angle` is the
 * direction from the middle to the side, against the ridge of the roof.
 */
const SIDES = [{ angle: -Math.PI / 2, edge: TRAY.halfB }, { angle: 0, edge: ENDS }, { angle: Math.PI, edge: ENDS }, { angle: Math.PI / 2, edge: TRAY.halfB }] as const
/**
 * Nobody can walk backwards, and in front there is the tray. So they stand at it aslant, radians, and leave by walking on, in a bend away from
 * it. All turn to the same side, or they would meet at a corner.
 */
const ASLANT = 0.73
/** The muzzle is a little further along the side than its middle, and so far inside the edge. Small ones only reach the hay that hangs over it. */
const BITE = { along: 0.08, inside: 0.15, less: 0.08 } as const

/** Where a tall one stands at one of the sides. */
const stallAt = ({ angle, edge }: (typeof SIDES)[number], look: Look, scale: number): Stall => {
  const out = FEEDER.yaw + angle
  const heading = out + Math.PI + ASLANT
  const muzzle = aside(aside(FEEDER, out, edge - BITE.inside * scale + BITE.less), out - Math.PI / 2, BITE.along)
  const { ahead, half } = bodyOf(look)
  return { at: aside(muzzle, heading, -ahead * scale), heading, rest: 'feed', half: half * scale }
}
export const stallsFor = (look: Look, scale: number): readonly Stall[] => SIDES.map((side) => stallAt(side, look, scale))

/**
 * From the edge of the tray to the muzzle of those that eat from the ground, metres, and how much of their length is left when the head is down
 * there. They look past the middle of the tray, radians, so that they can walk on without turning round.
 */
const CRUMBS = { away: [0.1, 0.45], down: 0.75, aslant: [0.3, 1.1] } as const

/** The side that people see from the hide, as an angle in the axes of the feeder. */
const [HIDE_A, HIDE_B] = localOf(FEEDER, HIDE.x, HIDE.z)
const SEEN = Math.atan2(HIDE_B, HIDE_A)

/** Somewhere around the tray, with the head to it: mostly where it can be seen from the hide. */
export const crumbsFor = (random: Random, look: Look, scale: number): Stall => {
  const { ahead, half } = bodyOf(look)
  const [turn, out] = [SEEN + between(random, -Math.PI, Math.PI) * random(), between(random, ...CRUMBS.away) + ahead * CRUMBS.down * scale]
  const [x, z] = placeIn(FEEDER, Math.cos(turn) * (TRAY.halfA + out), Math.sin(turn) * (TRAY.halfB + out))
  const at = { x, z }
  return { at, heading: toward(at, FEEDER) + between(random, ...CRUMBS.aslant), rest: 'graze', half: half * scale }
}

const TURN = Math.PI * 2
/** The same angle, 0 to a full turn. */
const positive = (angle: number): number => ((angle % TURN) + TURN) % TURN
/** Distance between two points of a bend, metres. */
const POINT = 0.2

/** On from where somebody stands, in a bend of `by` radians: always to the side that leads away from the tray. */
export const bend = ({ at, heading }: Standing, by: number, radius: number): readonly Place[] => {
  const count = Math.max(1, Math.ceil((by * radius) / POINT))
  return Array.from({ length: count }, (_, n) => {
    const now = heading + (by * (n + 1)) / count
    return { x: at.x + radius * (Math.sin(now) - Math.sin(heading)), z: at.z - radius * (Math.cos(now) - Math.cos(heading)) }
  })
}

/** Which way around the feeder: angles grow or shrink. */
export type Sense = 1 | -1
/** How far it is around the feeder from one place to another if one goes that way round, radians. */
export const roundTo = (from: Place, to: Place, sense: Sense): number => positive(sense * (toward(FEEDER, to) - toward(FEEDER, from)))

/** Already on its way out while it goes round, radians. */
const OUTWARD = 0.35
/** Turns away until it goes around the feeder that way. */
export const turnAway = (from: Standing, sense: Sense, radius: number): readonly Place[] =>
  bend(from, positive(toward(FEEDER, from.at) + sense * (Math.PI / 2 - OUTWARD) - from.heading), radius)

/** Places along a trunk from the rump to the chest, in parts of half its length. */
const TRUNK = [-0.9, -0.3, 0.3, 0.9] as const
/** Whether one of them would stand in another one: `room` is between the middles of their backs. */
export const isCrowded = (one: Stall, others: readonly Stall[], room: number): boolean => {
  const trunk = ({ at, heading, half }: Stall): readonly Place[] => TRUNK.map((along) => aside(at, heading, along * half))
  return others.some((other) => trunk(one).some((a) => trunk(other).some((b) => levelDistance(a, b) < room)))
}
