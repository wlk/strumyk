import type { AnimalKind, Look, Voice } from '../../config/fauna'
import type { Season } from '../../config/settings'
import { paceOf, type SkyBird } from '../../config/skyBirds'
import { between, type Random } from '../../core/random'
import { squirrelVisit } from './climbing'
import type { Member, Walkers } from './company'
import { doSomething } from './errands'
import { buzzardVisit, formation, kingfisherVisit, mallardVisit, placesInView, pondsInView, songbirdVisit, woodpeckerVisit, type SongbirdHabits } from './flying'
import { move, tracking, type Leg } from './route'
import { choosiness } from './trust'
import { visit } from './visit'
import { aside, findWay, isPassable, onGround, sightLine, toward, wandering, WALKERS, type Scene } from './walking'
import { ahead } from './watcher'

/** Who comes and what they do, or null if this is no place for them. */
export type Plan = (scene: Scene, season: Season) => readonly Member[] | null

const count = (random: Random, from: number, to: number): number => from + Math.floor(random() * (to - from + 1))
const alone = (look: Look, legs: readonly Leg[] | null, scale = 1): readonly Member[] | null => legs && [{ look, legs, scale, wait: 0 }]
/** `rare` that often instead of `usual`, 0..1. */
const either = (random: Random, usual: Look, rare: Look, often: number): Look => (random() < often ? rare : usual)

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
  jay: { speed: 7.5, focus: [9, 17], stops: [2, 4], seconds: [3, 8], ground: 0.35, voice: 'jay', sings: 0.6 },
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
const hedgehog: Plan = (scene, season) => {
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
    // With its nose along the ground it finds what it eats.
    legs.push(tracking(move(points.slice(n, n + 8), ...walker.slow)), ...doSomething(random, 'hedgehog', season))
  }
  return alone('hedgehog', legs)
}

const wedge = (looks: readonly [usual: Look & SkyBird, rare: Look], voice: Voice, from: number, to: number): Plan => (scene) =>
  formation(scene, count(scene.random, from, to), voice, paceOf(looks[0], 'journey')).map((legs) => ({ look: either(scene.random, ...looks, 0.2), scale: 1, wait: 0, legs }))

export const PLANS: Readonly<Record<AnimalKind, Plan>> = {
  squirrel: (scene, season) => {
    const comes = squirrelVisit(scene, season)
    return comes && [{ look: squirrelLook(scene, season), scale: 1, wait: 0, ...comes }]
  },
  roeDeer: (scene, season) => visit(scene, 'roeDeer', season, deer(scene, season)),
  wildBoar: (scene, season) => visit(scene, 'wildBoar', season, boars(scene, season)),
  fox: (scene, season) => visit(scene, 'fox', season, { looks: [['fox', 1]], gap: 0 }),
  hare: (scene, season) => visit(scene, 'hare', season, hares(scene, season)),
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
