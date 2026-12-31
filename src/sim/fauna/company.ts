import type { Look, Voice } from '../../config/fauna'
import { between } from '../../core/random'
import type { TreePlacement } from '../../world/layout'
import { noseOf } from './errands'
import { lengthOf, move, secondsOf, secondsUntil, stay, type Leg, type Rest, type Waypoint } from './route'
import type { Standing } from './stalls'
import { cutWay, onGround, WALKERS, type Place, type Range, type Runner, type Scene, type Tracks, type Walker } from './walking'

/** Those who come together: out of the forest one behind the other, everybody to something of its own, and off again as they came. */

/** One of those who come, and what it does. */
export interface Member {
  readonly look: Look
  readonly scale: number
  /** Seconds after the first one. */
  readonly wait: number
  /** At least one of them leads somewhere: it begins where that one does. */
  readonly legs: readonly Leg[]
  /** The trees it climbs. */
  readonly trunks?: readonly TreePlacement[]
}

export interface Walkers { readonly looks: readonly (readonly [look: Look, scale: number])[]; /** Metres between two of them. */ readonly gap: number; /** Heard where the first one stops. */ readonly voice?: Voice }

/** One of them, between the end of the track on which they come and the beginning of the one on which they leave. */
export interface Guest {
  readonly look: Look
  readonly scale: number
  readonly walker: Walker
  /** From the end of the track to its first place, or null if no way leads there. */
  readonly wayIn: (gate: Place) => readonly Place[] | null
  /** What it does for about so many seconds, and how it stands in the end. */
  readonly busy: (seconds: number) => { readonly legs: readonly Leg[]; readonly end: Standing }
  readonly wayOut: (from: Standing, gate: Place) => readonly Place[] | null
  /** What it goes on with while it waits for the others. */
  readonly waits: Rest
}
/** How long the first one stays, and everybody at least, seconds. */
export interface Stays { readonly all: Range; readonly least: number }

/** They hurry until so many metres are left, and stop for a look around when there are so many left. */
const APPROACH = { slow: 10, look: 6, seconds: [2, 4.5] } as const
/** Nobody goes on before the one in front does: seconds after the look around, and when they leave. */
const LATER = { looked: 0.5, leaves: [0.6, 1.4] } as const
/** From the middle of one to that of the next there are at least so many times the length of both of their noses. */
const CLEAR = 1.15
/** Those are on their way somewhere. The others go on looking for food while they leave. */
const HURRIES: ReadonlySet<Runner> = new Set(['fox', 'hare'])

/** Quickly out of the forest and slowly up to where they want to be, with a look around before that: all of a file stop at once. `lead`: metres from the beginning to where the first one would stand. */
const approach = (points: readonly Waypoint[], { quick, slow }: Walker, lead: number, look: Leg): readonly Leg[] => {
  const parts = cutWay(points, [lead - APPROACH.slow, lead - APPROACH.look])
  return parts.flatMap((part, n) => {
    const left = parts.length - 1 - n
    return [move(part, ...(left > 1 ? quick : slow)), ...(left === 1 ? [look] : [])]
  })
}

/** It waits for so many seconds more where it is. */
const waiting = (legs: readonly Leg[], rest: Rest, seconds: number): readonly Leg[] => {
  const last = legs.at(-1)
  return last?.type === 'stay' && (last.rest === rest || seconds < 1) ? [...legs.slice(0, -1), { ...last, seconds: last.seconds + seconds }] : [...legs, stay(rest, seconds)]
}

/**
 * Those who are in it already: how far the first one goes to its place and how far the last one is behind it, metres, and when the last one leaves its
 * place and sets out on the way home, seconds.
 */
interface File { readonly members: readonly Member[]; readonly lead: number; readonly behind: number; readonly leaves: number; readonly sets: number; /** How long they look around. */ readonly looks: number }

/** The next one in the file comes a little later than the one before, and leaves a little later. Who finds no way stays at home. */
const joining = (scene: Scene, kind: Runner, { gap, voice }: Walkers, { come, go }: Tracks, stays: Stays) => (file: File, guest: Guest): File => {
  const { random } = scene
  const { slow, quick } = WALKERS[kind]
  const { look, scale, walker } = guest
  const n = file.members.length
  const way = guest.wayIn(come[0]!)
  if (!way) return file
  const before = file.members.at(-1)
  const distance = before ? Math.max(gap, (noseOf(before.look) * before.scale + noseOf(look) * scale) * CLEAR) : 0
  const behind = file.behind + distance
  const points = onGround(scene, walker, [...come.slice(1).toReversed(), ...way])
  const lead = n === 0 ? lengthOf(move(points, ...slow)) : file.lead
  // When the first one is so far ahead, whatever it does until then. Who comes after they have looked around must not walk into those who still do.
  const wait = n === 0 ? 0 : secondsUntil(file.members[0]!.legs, behind) + (lead - behind > APPROACH.look ? 0 : n * LATER.looked)
  const legs = approach(points, walker, lead - behind, stay('stand', file.looks + n * LATER.looked, n === 0 ? voice : undefined))
  const comes = wait + secondsOf(legs)
  const { legs: doings, end } = guest.busy(n === 0 ? between(random, ...stays.all) : Math.max(stays.least, file.leaves + between(random, ...LATER.leaves) - comes))
  const leaves = comes + secondsOf(doings)
  const off = guest.wayOut(end, go[0]!)
  if (!off) return file
  // On the track home they keep their distance again: who would be there too early goes on for a while.
  const pace = HURRIES.has(kind) ? quick : slow
  const sets = leaves + secondsOf([move(onGround(scene, walker, [...off, go[0]!]), ...pace)])
  const late = Math.max(0, file.sets + distance / pace[1] - sets)
  const home = move(onGround(scene, walker, [...off, ...go]), ...pace)
  return { ...file, members: [...file.members, { look, scale, wait, legs: [...legs, ...waiting(doings, guest.waits, late), home] }], lead, behind, leaves: leaves + late, sets: sets + late }
}

export const inFile = (scene: Scene, kind: Runner, walkers: Walkers, tracks: Tracks, guests: readonly Guest[], stays: Stays): readonly Member[] => {
  const nobody: File = { members: [], lead: 0, behind: 0, leaves: 0, sets: -Infinity, looks: between(scene.random, ...APPROACH.seconds) }
  return guests.reduce(joining(scene, kind, walkers, tracks, stays), nobody).members
}
