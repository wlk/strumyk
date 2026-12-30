import { lerp, levelDistance } from '../../core/math'
import { between } from '../../core/random'
import { FEEDER } from '../../world/feeder/place'
import type { Member, Walkers } from './plans'
import { lengthOf, move, stay, type Leg, type Waypoint } from './route'
import { bend, crumbsFor, isCrowded, isTall, measuresOf, roundTo, stallsFor, turnAway, type Sense, type Stall, type Standing } from './stalls'
import { aside, cutWay, findWay, isPassable, onGround, STEP, toward, wandering, WALKERS, type Place, type Runner, type Scene, type Walker } from './walking'
import { canSee } from './watcher'

/**
 * A visit to the feeder: out of the forest on one track, around the tray to a place at it, half a minute of eating, and off again together.
 * The tall ones stand at the tray, one on each side, the others look for what fell beside it.
 */

/** Tracks begin so far from the middle of the feeder, metres. Closer to it everybody has a way of its own. */
const GATE = 3.4
/** How often a track is looked for, how far it may go, and how long that of the way home has to be, metres. */
const TRACK = { tries: 6, longest: 48, home: 10 } as const
/** They come and go in different directions, and tracks do not lead quite straight away from the feeder: radians. */
const ANGLES = { apart: 1.1, beside: 0.5 } as const
/** They hurry until so many metres are left, and stop for a look around when there are so many left. */
const APPROACH = { slow: 10, look: 6, seconds: [2, 4.5] } as const
/** The last metres to the tray are straight. */
const RUN_UP = 1.2
/** Around the feeder the ground is looked at every so many metres. */
const ROUND = 0.6
/** The distance from it changes evenly, or late, or at once: one of these mostly leads past a trunk. */
const SPIRALS = [1, 3, 0.33] as const
/** Ways are smoothed, which cuts corners: so much more room is asked for, metres. */
const CUT = 0.1
/** How long they stay, for how long they eat before they look up, and the shortest bite, seconds. */
const MEAL = { all: [26, 36], bite: [7, 13], look: [1.5, 3.2], least: 3 } as const
/** Those that eat from the ground go on a little instead of looking up: in a bend of so many radians. */
const GOES_ON = [0.7, 1.9] as const
/** Nobody goes on before the one in front does: seconds. */
const LATER = [0.6, 1.4] as const
/** Places on the ground that are looked at for one of them. */
const TRIES = 16
/** Between the backs of two of them, metres. */
const ROOM = 0.5
/** Smaller ones follow their mother. */
const GROWN = 0.8
const SENSES = [1, -1] as const

interface Guest { readonly look: Member['look']; readonly scale: number; readonly stall: Stall; /** How it walks close to the tray. */ readonly walker: Walker; /** Radius of its bends, metres. */ readonly radius: number }
/** Two tracks through the forest, both from the feeder outwards. */
interface Tracks { readonly come: readonly Place[]; readonly go: readonly Place[] }

const findTrack = (scene: Scene, walker: Walker, angleOf: () => number, suits: (way: readonly Place[]) => boolean, isDone?: (at: Place) => boolean): readonly Place[] | null => {
  const { random } = scene
  for (let n = 0; n < TRACK.tries; n++) {
    const angle = angleOf()
    const gate = aside(FEEDER, angle, GATE)
    if (!isPassable(scene, walker, gate)) continue
    const way = findWay(scene, walker, gate, wandering(angle + between(random, -ANGLES.beside, ANGLES.beside), random), TRACK.longest, isDone)
    if (suits(way)) return way
  }
  return null
}

/** Nobody sees where the first one begins. */
const findTracks = (scene: Scene, walker: Walker): Tracks | null => {
  const { watcher, random } = scene
  const isHidden = (at: Place): boolean => !canSee(watcher, at)
  const come = findTrack(scene, walker, () => random() * Math.PI * 2, (way) => isHidden(way.at(-1)!), isHidden)
  if (!come) return null
  const from = toward(FEEDER, come[0]!)
  const go = findTrack(scene, walker, () => from + between(random, ANGLES.apart, Math.PI * 2 - ANGLES.apart), (way) => way.length * STEP > TRACK.home)
  return go && { come, go }
}

/** Around the feeder without the first and the last place. Null if something stands there. */
const around = (scene: Scene, walker: Walker, from: Place, to: Place, sense: Sense): readonly Place[] | null => {
  const [angle, by, near, far] = [toward(FEEDER, from), sense * roundTo(from, to, sense), levelDistance(FEEDER, from), levelDistance(FEEDER, to)]
  const count = Math.max(1, Math.ceil(Math.hypot(by * Math.max(near, far), far - near) / ROUND))
  for (const late of SPIRALS) {
    const way = Array.from({ length: count - 1 }, (_, n) => aside(FEEDER, angle + (by * (n + 1)) / count, lerp(near, far, ((n + 1) / count) ** late)))
    if (way.every((at) => isPassable(scene, { ...walker, room: walker.room + CUT }, at))) return way
  }
  return null
}

const isFreeWay = (scene: Scene, walker: Walker, way: readonly Place[]): boolean => way.every((at) => isPassable(scene, walker, at))

/** From the end of the track to the tray, the shorter way round if that is free. */
const wayIn = (scene: Scene, { walker, stall: { at, heading } }: Guest, gate: Place): readonly Place[] | null => {
  const front = aside(at, heading, -RUN_UP)
  if (!isFreeWay(scene, walker, [front, aside(at, heading, -RUN_UP / 2)])) return null
  for (const sense of SENSES.toSorted((a, b) => roundTo(gate, front, a) - roundTo(gate, front, b))) {
    const way = around(scene, walker, gate, front, sense)
    if (way) return [gate, ...way, front, at]
  }
  return null
}

/** Away from the tray in a bend, and around it to the track that leads home. */
const wayOut = (scene: Scene, { walker, radius }: Guest, from: Standing, gate: Place): readonly Place[] | null => {
  const ways = SENSES.map((sense) => {
    const turn = turnAway(from, sense, radius)
    return { sense, turn, length: turn.length * STEP + roundTo(turn.at(-1)!, gate, sense) * GATE }
  })
  for (const { sense, turn } of ways.toSorted((a, b) => a.length - b.length)) {
    const way = isFreeWay(scene, walker, turn) ? around(scene, walker, turn.at(-1)!, gate, sense) : null
    if (way) return [from.at, ...turn, ...way]
  }
  return null
}

const secondsOf = (legs: readonly Leg[]): number => legs.reduce((sum, leg) => sum + (leg.type === 'stay' ? leg.seconds : lengthOf(leg) / leg.speed), 0)

/** Quickly out of the forest and slowly up to the tray, with a look around before that: all of a file stop at once. `lead`: metres from the beginning to where the first one would stand. */
const approach = (points: readonly Waypoint[], { quick, slow }: Walker, lead: number, look: Leg): readonly Leg[] => {
  const parts = cutWay(points, [lead - APPROACH.slow, lead - APPROACH.look])
  return parts.flatMap((part, n) => {
    const left = parts.length - 1 - n
    return [move(part, ...(left > 1 ? quick : slow)), ...(left === 1 ? [look] : [])]
  })
}

/** Eats for so many seconds. At the tray it looks up now and then, on the ground it goes on a little if nobody stands there. */
const eat = (scene: Scene, { walker, radius, stall }: Guest, others: readonly Stall[], seconds: number): { readonly legs: readonly Leg[]; readonly end: Standing } => {
  const { random } = scene
  const goOn = (from: Standing): { readonly end: Standing; readonly leg: Leg } | null => {
    const by = between(random, ...GOES_ON)
    const places = bend(from, by, radius)
    const end = { at: places.at(-1)!, heading: from.heading + by }
    const isFree = isFreeWay(scene, walker, places) && !isCrowded({ ...stall, ...end }, others, ROOM)
    return isFree ? { end, leg: move(onGround(scene, walker, [from.at, ...places]), ...walker.slow) } : null
  }
  const legs: Leg[] = []
  let end: Standing = stall
  for (let left = seconds; ;) {
    const bite = between(random, ...MEAL.bite)
    if (left - bite < MEAL.least + MEAL.look[1]) return { legs: [...legs, stay(stall.rest, left)], end }
    const next = stall.rest === 'graze' ? goOn(end) : null
    const pause = next?.leg ?? stay('stand', between(random, ...MEAL.look))
    legs.push(stay(stall.rest, bite), pause)
    end = next?.end ?? end
    left -= bite + secondsOf([pause])
  }
}

/** Where everybody stands: first the tall ones at the tray, then the others beside it. Who finds no place does not come along. */
const seat = (scene: Scene, kind: Runner, { looks }: Walkers): readonly Guest[] => looks.toSorted(([a], [b]) => Number(isTall(b)) - Number(isTall(a))).reduce<readonly Guest[]>((guests, [look, scale]) => {
  const { room, radius } = measuresOf(look, scale)
  const walker = { ...WALKERS[kind], room }
  const taken = guests.map((guest) => guest.stall)
  // A place is only good if one can also turn away from it.
  const isGood = (stall: Stall): boolean => isPassable(scene, walker, stall.at) && !isCrowded(stall, taken, ROOM) && SENSES.some((sense) => isFreeWay(scene, walker, turnAway(stall, sense, radius)))
  const atTray = isTall(look) ? stallsFor(look, scale).find(isGood) : undefined
  const stall = atTray ?? Array.from({ length: TRIES }, () => crumbsFor(scene.random, look, scale)).find(isGood)
  return stall ? [...guests, { look, scale, stall, walker, radius }] : guests
}, [])

/** Grown ones come first, and small ones last. */
const rank = ({ look, scale }: Pick<Member, 'look' | 'scale'>): number => Number(isTall(look)) + Number(scale > GROWN)
/** The order of the file. Of the grown ones that with the longest way round goes first: nobody has to pass somebody who eats already. */
const inOrder = (guests: readonly Guest[], gate: Place): readonly Guest[] => {
  const way = ({ stall }: Guest): number => Math.min(...SENSES.map((sense) => roundTo(gate, stall.at, sense)))
  return guests.toSorted((a, b) => rank(b) - rank(a) || way(b) - way(a))
}

/** Those who are in it already: how far the first one goes to its place, metres, and when the last one leaves the tray and sets out on the way home, seconds. */
interface File { readonly members: readonly Member[]; readonly lead: number; readonly leaves: number; readonly sets: number }

/** The next one in the file comes a little later than the one before, and leaves a little later. Who finds no way stays at home. */
const joining = (scene: Scene, kind: Runner, { gap, voice }: Walkers, { come, go }: Tracks) => (file: File, guest: Guest, _: number, guests: readonly Guest[]): File => {
  const { random } = scene
  const { slow, quick } = WALKERS[kind]
  const { look, scale, walker } = guest
  const n = file.members.length
  const way = wayIn(scene, guest, come[0]!)
  if (!way) return file
  const points = onGround(scene, walker, [...come.slice(1).toReversed(), ...way])
  const lead = n === 0 ? lengthOf(move(points, ...slow)) : file.lead
  const wait = (n * gap) / quick[1]
  const legs = approach(points, walker, lead - n * gap, stay('stand', between(random, ...APPROACH.seconds) + n * LATER[1], n === 0 ? voice : undefined))
  const comes = wait + secondsOf(legs)
  const leaves = n === 0 ? comes + between(random, ...MEAL.all) : Math.max(comes + MEAL.least, file.leaves + between(random, ...LATER))
  const { legs: meal, end } = eat(scene, guest, guests.filter((other) => other !== guest).map(({ stall }) => stall), leaves - comes)
  const off = wayOut(scene, guest, end, go[0]!)
  if (!off) return file
  // On the track home they keep their distance again: who would be there too early eats on.
  const sets = leaves + lengthOf(move(onGround(scene, walker, [...off, go[0]!]), ...slow)) / slow[1]
  const late = Math.max(0, file.sets + gap / slow[1] - sets)
  const home = move(onGround(scene, walker, [...off, ...go]), ...slow)
  return { members: [...file.members, { look, scale, wait, legs: [...legs, ...meal, stay(guest.stall.rest, late), home] }], lead, leaves: leaves + late, sets: sets + late }
}

/** Null where they find no way to the tray that begins out of sight. */
export const atTray = (scene: Scene, kind: Runner, walkers: Walkers): readonly Member[] | null => {
  const tracks = findTracks(scene, WALKERS[kind])
  if (!tracks) return null
  const nobody: File = { members: [], lead: 0, leaves: 0, sets: -Infinity }
  const { members } = inOrder(seat(scene, kind, walkers), tracks.come[0]!).reduce(joining(scene, kind, walkers, tracks), nobody)
  // Young ones do not come alone.
  const grown = Math.max(...walkers.looks.map(([look, scale]) => rank({ look, scale })))
  return members.length > 0 && rank(members[0]!) === grown ? members : null
}
