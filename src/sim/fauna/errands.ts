import type { Look } from '../../config/fauna'
import type { Season } from '../../config/settings'
import { levelDistance, turnBetween } from '../../core/math'
import { between, type Random } from '../../core/random'
import { zAt } from '../../world/stream'
import type { Thing } from './habitat'
import { move, secondsOf, stay, tracking, type Leg, type Rest } from './route'
import type { Standing } from './stalls'
import { aside, isPassable, onGround, toward, wayTo, type Place, type Range, type Runner, type Scene, type Walker } from './walking'

/**
 * What animals come for. Each of them goes to something that is worth a stop, stands there as it has to, does what its kind does there, and goes on to
 * the next one. What is known of them, and where it was read, is in `docs/design/animals.md`.
 */

/** Anywhere on even ground, at the foot of a trunk, a rock or a log, or at the edge of the water. */
type Site = 'open' | 'thing' | 'water'
/** Something it does, and for how many seconds. */
type Act = readonly [rest: Rest, seconds: Range]
interface Errand {
  readonly site: Site
  /** How often, compared to the others of its kind. */
  readonly often: number
  readonly acts: readonly Act[]
  /** Only while snow lies. */
  readonly inSnow?: true
}

const ERRANDS: Readonly<Record<Runner, readonly Errand[]>> = {
  roeDeer: [
    { site: 'open', often: 5, acts: [['graze', [8, 17]], ['stand', [1, 2.4]]] },
    { site: 'thing', often: 2.5, acts: [['sniff', [1.5, 3]], ['stand', [0.8, 2]]] },
    { site: 'water', often: 1, acts: [['drink', [4, 8]], ['stand', [1, 2.4]]] },
    { site: 'open', often: 8, acts: [['dig', [1.5, 3.5]], ['graze', [6, 13]], ['stand', [1, 2]]], inSnow: true },
  ],
  wildBoar: [
    { site: 'open', often: 4, acts: [['root', [8, 18]]] },
    { site: 'thing', often: 4, acts: [['sniff', [0.8, 1.8]], ['root', [7, 15]]] },
    { site: 'water', often: 0.7, acts: [['drink', [3, 6]]] },
  ],
  fox: [
    { site: 'thing', often: 4, acts: [['sniff', [1.5, 3]], ['dig', [2, 4.5]], ['sniff', [1, 2]]] },
    { site: 'thing', often: 3, acts: [['sniff', [2, 4]], ['stand', [0.8, 2]]] },
    // It listens for mice.
    { site: 'open', often: 2, acts: [['stand', [2, 4.5]], ['sniff', [1, 2.5]]] },
    { site: 'water', often: 1, acts: [['drink', [3, 5]], ['stand', [0.8, 2]]] },
  ],
  hare: [
    { site: 'open', often: 5, acts: [['graze', [5, 12]], ['stand', [0.8, 2]]] },
    { site: 'open', often: 2, acts: [['sniff', [0.8, 1.6]], ['graze', [4, 10]]] },
    { site: 'open', often: 2, acts: [['groom', [3, 6]], ['sit', [1.5, 4]]] },
    { site: 'thing', often: 1, acts: [['sniff', [1, 2]], ['sit', [2, 5]]] },
  ],
  hedgehog: [
    { site: 'open', often: 3, acts: [['sniff', [1.5, 3]]] },
    { site: 'open', often: 3, acts: [['sniff', [0.8, 1.8]], ['dig', [1.5, 3]], ['graze', [3, 6]]] },
    { site: 'open', often: 1, acts: [['stand', [1, 2.5]]] },
  ],
  // It smells what it has buried, digs it out, and sits up to eat it.
  squirrel: [
    { site: 'open', often: 3, acts: [['sniff', [0.7, 1.4]], ['dig', [1.6, 3]], ['sit', [3, 7]]] },
    { site: 'open', often: 3, acts: [['sniff', [0.6, 1.4]]] },
    { site: 'open', often: 2, acts: [['sit', [1.5, 4]]] },
    { site: 'open', often: 1, acts: [['groom', [1.5, 4]]] },
  ],
  blackbird: [
    { site: 'open', often: 2, acts: [['peck', [1, 3.5]]] },
    { site: 'open', often: 1, acts: [['perch', [0.8, 2.5]]] },
  ],
  mallards: [{ site: 'open', often: 1, acts: [['float', [2.5, 7]]] }],
}

/** How far ahead of its middle somebody has the nose when it is at the ground, metres at scale 1. `tests/errandPoses.test.ts` measures it. */
const NOSES: Readonly<Partial<Record<Look, number>>> = { roeBuck: 0.62, roeDoe: 0.62, roeWinter: 0.62, fawn: 0.64, boar: 0.79, boarYoung: 0.79, piglet: 0.26, fox: 0.4, hare: 0.34 }
const SMALL_NOSE = 0.13
export const noseOf = (look: Look): number => NOSES[look] ?? SMALL_NOSE

/** So far from the middle of its own place somebody looks for things, metres: less where others are around. */
export const REACH = { shared: 3.4, alone: 6 } as const
/**
 * How things are looked for. They are at least `least` metres from where somebody stands. `tries`: places that are compared; the best of them is the one
 * for which it has to turn least, and `ways`: for so many of them a way is looked for. `far`: a metre more is as bad as a turn by so many radians.
 */
const LOOKS = { least: 0.7, tries: 5, ways: 2, far: 0.12 } as const
/** Among others somebody who feeds goes on by a few steps, straight ahead or a little aside: metres and radians. */
const ON = { metres: [0.8, 1.9], aside: 0.7 } as const
/** Nobody can walk backwards: they stand at a thing aslant, radians, with the nose so far from it, metres, and leave by walking on. */
const AT_THING = { aslant: 0.65, gap: 0.05 } as const
/** Smaller things are not worth a visit, and larger ones cannot be gone up to, metres. */
const THINGS = [0.09, 1.1] as const
/** They stop only where it is no steeper than this, looked at so far to all sides, metres. */
const EVEN = { rise: 0.32, around: 0.35 } as const
/** The water has to be this deep where the mouth is, and no further below the feet than this, metres. The bank is looked at every so many metres. */
const WATER = { deep: 0.02, below: 0.22, every: 0.3, over: 0.07 } as const
/** Up to somebody else's place they keep away by this part of the length of their noses. */
const MARGIN = 1
/** The last bit of a way is straight, metres. */
const RUN_UP = 0.8
/** What is left is not worth going on for, seconds. An act is not cut shorter than this. */
const ENOUGH = { left: 2.5, act: 0.7 } as const
/** So often they have the nose at the ground on their way to the next stop, 0..1. */
const TRACKS: Readonly<Partial<Record<Runner, number>>> = { fox: 0.55, wildBoar: 0.4, hedgehog: 0.9 }

/** Somebody with a place of its own. */
export interface Owner {
  readonly kind: Runner
  readonly look: Look
  readonly scale: number
  readonly season: Season
  readonly walker: Walker
  /** The middle of its place. */
  readonly home: Place
  /** The middles of the places of those who came along, and the length of their noses, metres. */
  readonly others: readonly (Place & { readonly nose: number })[]
  /** The steepest ground on which it stops, metres per metre. Without it only even ground will do. */
  readonly steep?: number
}
/** Where it stops next, how it gets there, how it stands then and what it does. */
export interface Stop { readonly way: readonly Place[]; readonly stands: Standing; readonly acts: readonly Act[] }

const possible = (kind: Runner, season: Season, site?: Site): readonly Errand[] =>
  ERRANDS[kind].filter((errand) => (!errand.inSnow || season === 'winter') && (site === undefined || errand.site === site))
const choose = (random: Random, errands: readonly Errand[]): Errand => {
  let left = random() * errands.reduce((sum, { often }) => sum + often, 0)
  return errands.find(({ often }) => (left -= often) <= 0) ?? errands[0]!
}
const staysFor = (random: Random, acts: readonly Act[]): readonly Leg[] => acts.map(([rest, seconds]) => stay(rest, between(random, ...seconds)))
/** What one of this kind does where it stops on open ground. */
export const doSomething = (random: Random, kind: Runner, season: Season): readonly Leg[] => staysFor(random, choose(random, possible(kind, season, 'open')).acts)
/** What it does most of the time. */
export const usualRest = (kind: Runner): Rest => ERRANDS[kind][0]!.acts[0]![0]

const noseLength = ({ look, scale }: Pick<Owner, 'look' | 'scale'>): number => noseOf(look) * scale
/** Nearer to the middle of its own place than to that of anybody else. */
const isMine = ({ home, others, ...who }: Owner, at: Place): boolean => {
  const own = levelDistance(at, home)
  return others.every((other) => levelDistance(at, other) - own > (noseLength(who) + other.nose) * MARGIN)
}
const isEven = ({ habitat }: Scene, { x, z }: Place, rise: number): boolean => {
  const { around } = EVEN
  return Math.hypot(habitat.heightAt(x + around, z) - habitat.heightAt(x - around, z), habitat.heightAt(x, z + around) - habitat.heightAt(x, z - around)) < 2 * around * rise
}
const isDry = ({ habitat }: Scene, { x, z }: Place): boolean => habitat.depthAt(x, z) < WATER.deep
/** A place to stand and to do something. `rise`: the steepest ground that will do, metres per metre. */
export const isGoodPlace = (scene: Scene, walker: Walker, at: Place, rise: number = EVEN.rise): boolean =>
  isPassable(scene, walker, at) && (walker.swims || (isDry(scene, at) && isEven(scene, at, rise)))

/** A place that may be gone to. `heading` is null where it does not matter. */
interface Spot { readonly at: Place; readonly heading: number | null }

const reachOf = ({ others }: Owner): number => (others.length > 0 ? REACH.shared : REACH.alone)

const openSpots = ({ random }: Scene, owner: Owner, { at, heading }: Standing): readonly Spot[] => Array.from({ length: LOOKS.tries }, (_, n) => ({
  heading: null, at: owner.others.length > 0 && n % 2 === 0 ? aside(at, heading + between(random, -ON.aside, ON.aside), between(random, ...ON.metres))
    : aside(owner.home, random() * 2 * Math.PI, reachOf(owner) * Math.sqrt(random())),
}))

/** How somebody who comes from there stands at a thing: `side` is 1 or -1. */
const besideThing = (owner: Owner, thing: Thing, from: Place, side: number): Spot => {
  const [nose, back] = [noseLength(owner), toward(thing, from)]
  const [ahead, beside] = [nose * Math.cos(AT_THING.aslant), nose * Math.sin(AT_THING.aslant)]
  const reaches = ahead + Math.sqrt(Math.max(0, (thing.r + AT_THING.gap) ** 2 - beside ** 2))
  return { at: aside(thing, back, Math.max(reaches, thing.r + owner.walker.room + AT_THING.gap)), heading: back + Math.PI + side * AT_THING.aslant }
}
const thingSpots = ({ habitat, random }: Scene, owner: Owner, { at: from }: Standing): readonly Spot[] => {
  const things = habitat.thingsNear(owner.home.x, owner.home.z, reachOf(owner)).filter(({ r }) => r > THINGS[0] && r < THINGS[1])
  // A log consists of many of them.
  const some = things.length <= LOOKS.tries ? things : Array.from({ length: LOOKS.tries }, () => things[Math.floor(random() * things.length)]!)
  return some.map((thing) => besideThing(owner, thing, from, random() < 0.5 ? 1 : -1))
}

/** Where the mouth reaches the water, straight on from its place to the stream or a little aside. */
const waterSpots = ({ habitat, random }: Scene, owner: Owner): readonly Spot[] => {
  const { home } = owner
  const reach = reachOf(owner)
  const goal = { x: home.x + between(random, -2, 2), z: zAt(home.x, 0) }
  if (levelDistance(home, goal) > reach * 2) return []
  const heading = toward(home, goal)
  for (let metres = 0; metres < reach + noseLength(owner); metres += WATER.every) {
    const edge = aside(home, heading, metres)
    if (habitat.depthAt(edge.x, edge.z) < WATER.deep) continue
    const at = aside(edge, heading, WATER.over - noseLength(owner))
    return habitat.heightAt(at.x, at.z) - habitat.levelAt(edge.x, edge.z) < WATER.below ? [{ at, heading }] : []
  }
  return []
}

const SPOTS: Readonly<Record<Site, (scene: Scene, owner: Owner, from: Standing) => readonly Spot[]>> = { open: openSpots, thing: thingSpots, water: waterSpots }

/** The way to a spot. The last bit leads straight to it, so that one stands as one has to. */
const wayToSpot = (scene: Scene, { walker }: Owner, { at: here, heading: facing }: Standing, { at, heading }: Spot): readonly Place[] | null => {
  if (heading === null) return wayTo(scene, walker, here, at, facing)
  const before = aside(at, heading, -RUN_UP)
  if (!isPassable(scene, walker, before)) return null
  const way = wayTo(scene, walker, here, before, facing)
  return way && [...way, at]
}

/** Nobody puts its nose into a trunk or a rock beside the thing that it came for. */
const hasRoomForNose = ({ habitat }: Scene, owner: Owner, { at, heading }: Standing): boolean => {
  const nose = aside(at, heading, noseLength(owner))
  return habitat.isFree(nose.x, nose.z, 0)
}

/** On to the next thing that is worth a stop, or null where nothing is. */
export const nextStop = (scene: Scene, owner: Owner, from: Standing): Stop | null => {
  const { kind, season, walker } = owner
  const wanted = choose(scene.random, possible(kind, season))
  // Where there is no thing and no water, there is still the ground.
  for (const errand of wanted.site === 'open' ? [wanted] : [wanted, choose(scene.random, possible(kind, season, 'open'))]) {
    const effort = ({ at }: Spot): number => Math.abs(turnBetween(from.heading, toward(from.at, at))) + LOOKS.far * levelDistance(from.at, at)
    const spots = SPOTS[errand.site](scene, owner, from).filter(({ at }) => levelDistance(from.at, at) > LOOKS.least && isMine(owner, at)).toSorted((a, b) => effort(a) - effort(b))
    let ways = 0
    for (const spot of spots) {
      if (ways === LOOKS.ways) break
      if (!isGoodPlace(scene, walker, spot.at, owner.steep)) continue
      ways++
      const way = wayToSpot(scene, owner, from, spot)
      const stands = way && { at: spot.at, heading: spot.heading ?? toward(way.at(-2)!, spot.at) }
      if (stands && hasRoomForNose(scene, owner, stands)) return { way, acts: errand.acts, stands }
    }
  }
  return null
}
/** Something to do where it stands already. */
export const stopHere = (scene: Scene, { kind, season }: Owner, stands: Standing): Stop => ({ way: [stands.at], stands, acts: choose(scene.random, possible(kind, season, 'open')).acts })

/** Shortened to about so many seconds, if they take longer. */
const within = (legs: readonly Leg[], seconds: number): readonly Leg[] => {
  const share = seconds / secondsOf(legs)
  return share >= 1 ? legs : legs.map((leg) => (leg.type === 'stay' ? { ...leg, seconds: Math.max(ENOUGH.act, leg.seconds * share) } : leg))
}

/** What it does from its first stop on, for about so many seconds, and how it stands in the end. */
export const busy = (scene: Scene, owner: Owner, first: Stop, seconds: number): { readonly legs: readonly Leg[]; readonly end: Standing } => {
  const { random } = scene
  const { kind, walker } = owner
  const legs: Leg[] = []
  let stop = first
  for (let left = seconds; ;) {
    const stays = within(staysFor(random, stop.acts), left)
    legs.push(...stays)
    left -= secondsOf(stays)
    if (left < ENOUGH.left) return { legs, end: stop.stands }
    const next = nextStop(scene, owner, stop.stands)
    stop = next ?? stopHere(scene, owner, stop.stands)
    if (!next) continue
    const on = move(onGround(scene, walker, next.way), ...walker.slow)
    legs.push(random() < (TRACKS[kind] ?? 0) ? tracking(on) : on)
    left -= secondsOf([on])
  }
}

/** Between the middles of two places: so many times the length of both noses, and so many metres more. `wider`: for every one more the group takes more room. */
const APART = { least: 1.25, more: 0.3, wider: 0.32, tries: 9, aside: 1.9 } as const

/**
 * Places around the first one for all that came along, none in that of another, and null for those that find none. `noses`: how long they are, metres.
 * `behind`: they are on this side of the first one, more or less, as an angle from +x to +z. Without it they are all around it.
 */
export const homesAround = ({ random }: Scene, first: Place, noses: readonly number[], suits: (at: Place) => boolean, behind?: number): readonly (Place | null)[] => {
  const room = (n: number, k: number): number => (noses[n]! + noses[k]!) * APART.least + APART.more
  const angle = (): number => (behind === undefined ? random() * 2 * Math.PI : behind + between(random, -APART.aside, APART.aside))
  const find = (homes: readonly (Place | null)[], n: number): Place | null => {
    for (let tries = 0; tries < APART.tries; tries++) {
      const at = aside(first, angle(), room(n, 0) * between(random, 1, 1 + APART.wider * noses.length))
      if (homes.every((other, k) => !other || levelDistance(at, other) > room(n, k)) && suits(at)) return at
    }
    return null
  }
  return noses.reduce<readonly (Place | null)[]>((homes, _, n) => [...homes, n === 0 ? first : find(homes, n)], [])
}
