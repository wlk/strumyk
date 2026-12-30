import type { AnimalKind, Look, Voice } from '../../config/fauna'
import type { Season } from '../../config/settings'
import { between, type Random } from '../../core/random'
import type { TreePlacement } from '../../world/layout'
import { squirrelVisit } from './climbing'
import { buzzardVisit, formation, kingfisherVisit, mallardVisit, placesInView, pondsInView, songbirdVisit, woodpeckerVisit, type SongbirdHabits } from './flying'
import { move, stay, type Leg } from './route'
import { choosiness } from './trust'
import { aside, crossView, findWay, isPassable, onGround, sightLine, strollAcross, toward, wandering, WALKERS, type Runner, type Scene } from './walking'
import { ahead } from './watcher'

export interface Member {
  readonly look: Look
  readonly scale: number
  /** Seconds after the first one. */
  readonly wait: number
  readonly legs: readonly Leg[]
  /** The trees it climbs. */
  readonly trunks?: readonly TreePlacement[]
}
/** Who comes and what they do, or null if this is no place for them. */
export type Plan = (scene: Scene, season: Season) => readonly Member[] | null

const count = (random: Random, from: number, to: number): number => from + Math.floor(random() * (to - from + 1))
const alone = (look: Look, legs: readonly Leg[] | null, scale = 1): readonly Member[] | null => legs && [{ look, legs, scale, wait: 0 }]
/** `rare` that often instead of `usual`, 0..1. */
const either = (random: Random, usual: Look, rare: Look, often: number): Look => (random() < often ? rare : usual)

export interface Walkers { readonly looks: readonly (readonly [look: Look, scale: number])[]; readonly gap: number; /** Heard where the first one stops. */ readonly voice?: Voice }

/** One behind the other on the same track, as deer and boar do. */
const file = (scene: Scene, kind: Runner, { looks, gap, voice }: Walkers): readonly Member[] | null => {
  const [walker, { random }] = [WALKERS[kind], scene]
  const crossing = crossView(scene, walker)
  if (!crossing) return null
  let after = between(random, -5, 1)
  const stops = Array.from({ length: count(random, ...walker.stops as [number, number]) }, () => {
    after += between(random, 2.5, 7)
    return { after, rest: walker.rest[Math.floor(random() * walker.rest.length)]!, seconds: between(random, ...walker.seconds) }
  })
  return looks.map(([look, scale], n) => ({
    look, scale, wait: (n * gap) / walker.quick[1],
    // Nobody goes on before the one in front does.
    legs: strollAcross(crossing, walker, stops.map((stop) => ({ ...stop, seconds: stop.seconds + n * 0.7, voice: n === 0 ? voice : undefined })), n * gap),
  }))
}

export const deer = ({ random }: Scene, season: Season): Walkers => {
  const herd = season === 'winter' || season === 'lateAutumn'
  const does = herd ? count(random, 2, 4) : count(random, 0, 2)
  // Fawns are born in May. They follow their mother and lose the spots by autumn.
  const fawns = season === 'summer' && does > 0 ? count(random, 0, 2) : 0
  const looks: readonly (readonly [Look, number])[] = herd
    ? Array.from({ length: does }, () => ['roeWinter', random() < 0.3 ? 0.84 : 1] as const)
    : [
        ...(does === 0 || random() < 0.4 ? [['roeBuck', 1.04] as const] : []), ...Array.from({ length: does }, () => ['roeDoe', 0.97] as const),
        ...Array.from({ length: fawns }, () => ['fawn', between(random, 0.5, 0.66)] as const),
      ]
  return { looks, gap: 2.6 }
}

export const boars = ({ random }: Scene, season: Season): Walkers => {
  const grown = Array.from({ length: count(random, 1, 3) }, () => ['boar', between(random, 0.88, 1.06)] as const)
  // The striped young ones are there from spring to summer; by autumn they look like small grown ones.
  const young = season === 'spring' || season === 'summer' ? Array.from({ length: count(random, 3, 5) }, () => ['piglet', between(random, 0.9, 1.15)] as const)
    : season === 'autumn' ? Array.from({ length: count(random, 0, 3) }, () => ['boarYoung', between(random, 0.5, 0.62)] as const)
      : Array.from({ length: count(random, 0, 2) }, () => ['boarYoung', between(random, 0.66, 0.78)] as const)
  return { looks: [...grown.slice(0, 1), ...young, ...grown.slice(1)], gap: young.length > 0 ? 1.25 : 2.2, voice: 'boar' }
}

/** In spring they chase each other. */
export const hares = ({ random }: Scene, season: Season): Walkers => ({ looks: Array.from({ length: season === 'spring' ? count(random, 1, 3) : 1 }, () => ['hare', 1] as const), gap: 2 })

export type Songbird = 'tits' | 'blackbird' | 'jay' | 'bullfinches'
const HABITS: Readonly<Record<Songbird, SongbirdHabits>> = {
  tits: { speed: 6.5, focus: [4.5, 10], stops: [3, 6], seconds: [1.5, 5], ground: 0, voice: 'greatTit', sings: 0.25 },
  blackbird: { speed: 8, focus: [6, 13], stops: [2, 3], seconds: [4, 10], ground: 0.7, voice: 'blackbird', sings: 0.6 },
  jay: { speed: 8.5, focus: [9, 17], stops: [2, 4], seconds: [3, 8], ground: 0.35, voice: 'jay', sings: 0.6 },
  bullfinches: { speed: 6.5, focus: [5, 11], stops: [2, 4], seconds: [5, 13], ground: 0.15, voice: 'bullfinch', sings: 0.4 },
}

/** Small birds that come together: how many, what each of them looks like, and how far apart they keep, metres. */
interface Flock { readonly size: number; readonly lookOf: (n: number) => Look; readonly reach: number; readonly habits: SongbirdHabits }
const FLOCKS: Readonly<Record<Songbird, (random: Random, season: Season) => Omit<Flock, 'habits'>>> = {
  tits: (random, season) => ({ lookOf: () => either(random, 'greatTit', 'blueTit', 0.4), size: season === 'spring' ? 2 : count(random, 2, season === 'winter' ? 6 : 4), reach: 2.5 }),
  blackbird: (random) => ({ lookOf: () => either(random, 'blackbird', 'blackbirdHen', 0.45), size: 1, reach: 1 }),
  jay: (random) => ({ lookOf: () => 'jay', size: count(random, 1, 2), reach: 3 }),
  bullfinches: (random) => ({ lookOf: (n) => (n % 2 === 0 ? 'bullfinch' : 'bullfinchHen'), size: count(random, 2, 5), reach: 1.8 }),
}
export const flockOf = (kind: Songbird, { random }: Scene, season: Season): Flock => ({ habits: HABITS[kind], ...FLOCKS[kind](random, season) })

/** Each of them comes a moment after the one before. `visit`: what one of them does, or null if it finds no way. */
export const together = ({ random }: Scene, { size, lookOf }: Flock, visit: () => readonly Leg[] | null): readonly Member[] | null => {
  const members = Array.from({ length: size }, (_, n) => ({ look: lookOf(n), scale: 1, wait: n * between(random, 0.3, 0.9), legs: visit() })).filter((member): member is Member => member.legs !== null)
  return members.length > 0 ? members : null
}

/** From tree to tree in the view of the player. */
const passing = (kind: Songbird): Plan => (scene, season) => {
  const flock = flockOf(kind, scene, season)
  const places = placesInView(scene, flock.habits)
  return together(scene, flock, () => songbirdVisit(scene, flock.habits, places, flock.reach))
}

export const squirrelLook = ({ random }: Scene, season: Season): Look => (season === 'winter' || season === 'lateAutumn' ? 'squirrelWinter' : either(random, 'squirrel', 'squirrelDark', 0.3))

/** So small and slow that it is simply there when the player comes along. */
const hedgehog: Plan = (scene) => {
  const { watcher, random } = scene
  const walker = WALKERS.hedgehog
  const place = aside(ahead(watcher, 3), sightLine(watcher) + between(random, -0.6, 0.6), between(random, ...walker.focus))
  if (!isPassable(scene, walker, place)) return null
  // It hardly sees anything, and walks up to somebody who sits still.
  const heading = choosiness(watcher) > 1 ? toward(place, watcher) : random() * 6.28
  const way = findWay(scene, walker, place, wandering(heading, random, 0.9), between(random, 9, 18))
  if (way.length < 6) return null
  const points = onGround(scene, walker, way)
  const legs: Leg[] = []
  for (let n = 0; n < points.length - 1; n += 7) {
    legs.push(move(points.slice(n, n + 8), ...walker.slow), stay(random() < 0.7 ? 'graze' : 'stand', between(random, ...walker.seconds)))
  }
  return alone('hedgehog', legs)
}

const wedge = (looks: readonly [usual: Look, rare: Look], voice: Voice, from: number, to: number): Plan => (scene) =>
  formation(scene, count(scene.random, from, to), voice).map((legs) => ({ look: either(scene.random, ...looks, 0.2), scale: 1, wait: 0, legs }))

export const PLANS: Readonly<Record<AnimalKind, Plan>> = {
  squirrel: (scene, season) => {
    const visit = squirrelVisit(scene)
    return visit && [{ look: squirrelLook(scene, season), scale: 1, wait: 0, ...visit }]
  },
  roeDeer: (scene, season) => file(scene, 'roeDeer', deer(scene, season)),
  wildBoar: (scene, season) => file(scene, 'wildBoar', boars(scene, season)),
  fox: (scene) => file(scene, 'fox', { looks: [['fox', 1]], gap: 0 }),
  hare: (scene, season) => file(scene, 'hare', hares(scene, season)),
  hedgehog,
  tits: passing('tits'),
  blackbird: passing('blackbird'),
  jay: passing('jay'),
  bullfinches: passing('bullfinches'),
  woodpecker: (scene, season) => alone(either(scene.random, 'woodpecker', 'woodpeckerHen', 0.45), woodpeckerVisit(scene, season === 'spring' || season === 'winter')),
  kingfisher: (scene) => (scene.isFrozen ? null : alone('kingfisher', kingfisherVisit(scene))),
  mallards: (scene) => {
    const ponds = scene.isFrozen ? null : pondsInView(scene, count(scene.random, 2, 4))
    const members = ponds?.flatMap((places, n): readonly Member[] => {
      const legs = mallardVisit(scene, places)
      return legs ? [{ look: n % 2 === 0 ? 'drake' : 'duck', scale: 1, wait: n * 0.6, legs }] : []
    })
    return members?.length ? members : null
  },
  cranes: wedge(['crane', 'craneYoung'], 'crane', 7, 15),
  geese: wedge(['goose', 'goose'], 'goose', 9, 19),
  buzzard: (scene) => alone(either(scene.random, 'buzzard', 'buzzardPale', 0.3), buzzardVisit(scene)),
}
