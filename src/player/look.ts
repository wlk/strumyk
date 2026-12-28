import { between, createRandom, pick, seedOf } from '../core/random'
import { FACES, WOOL, type Face, type Wool } from './face'

/** A colour of cloth as the light finds it where it is worn most: red, green and blue, 0..1, before any light. */
export type Cloth = readonly [red: number, green: number, blue: number]

/**
 * What tells one walker from another. Of their own look players see jacket, trousers and hands. `hood`: some like it over the head
 * in dry weather too. `chilly`: for some the same air feels so many degrees colder, for others warmer. What of all this somebody
 * wears depends on the weather (`clothing.ts`), but a shirt has the colour of the jacket and a cap that of the hat.
 */
export interface Look { readonly jacket: Cloth; readonly trousers: Cloth; readonly wool: Wool; readonly face: Face; readonly hood: boolean; readonly chilly: number }

/**
 * Waxed jackets as they are worn in a forest. The first is the olive one of the photos. They are few and far apart,
 * because mist and dusk leave little of a colour: two walkers must not be mistaken for each other.
 */
export const JACKETS: readonly Cloth[] = [
  [0.142, 0.142, 0.084], [0.3, 0.07, 0.045], [0.27, 0.185, 0.05], [0.065, 0.115, 0.23],
  [0.035, 0.17, 0.15], [0.19, 0.06, 0.15], [0.4, 0.36, 0.28], [0.045, 0.045, 0.05],
]

/** Heavy cotton trousers. The first are the brown ones of the photos. */
export const TROUSERS: readonly Cloth[] = [
  [0.155, 0.124, 0.088], [0.075, 0.075, 0.082], [0.24, 0.2, 0.125], [0.04, 0.055, 0.105], [0.075, 0.1, 0.05],
]

/** This share of people walks with the hood up whatever the weather. */
const HOODED = 0.4
/** Nobody feels the cold more than so many degrees differently than most do. */
export const CHILLY = 1.2

/** Looks are their own sequence: another use of names must not change what anybody wears. */
const LOOK_SEED = 5179

/** What somebody of this name looks like. Without a name it is what the photos show. */
export const lookOf = (name: string): Look => {
  if (name === '') return { jacket: JACKETS[0]!, trousers: TROUSERS[0]!, wool: WOOL[0]!, face: FACES[0]!, hood: false, chilly: 0 }
  const random = createRandom(seedOf(name) ^ LOOK_SEED)
  // What is new is picked last: everybody keeps what they wore before.
  return {
    jacket: pick(random, JACKETS), trousers: pick(random, TROUSERS), wool: pick(random, WOOL), face: pick(random, FACES), hood: random() < HOODED,
    chilly: between(random, -CHILLY, CHILLY),
  }
}

/** The one that is wanted, or else the next one that nobody has taken. */
const freeOf = <T>(all: readonly T[], wanted: T, taken: ReadonlySet<T>): T => {
  const from = all.indexOf(wanted)
  // More walkers than jackets do not fit into a room. If they ever do, some look alike.
  return all.map((_, n) => all[(from + n) % all.length]!).find((one) => !taken.has(one)) ?? wanted
}

/**
 * What everybody in a room looks like. Others know a walker by the jacket and by the hat, so no two wear the same:
 * whoever has the lower number keeps those of their name, the other takes the next ones that are free. All computers
 * of a room find the same, because they know the same numbers and names. A face is that of the name, whoever is there:
 * clothes can be changed on the way.
 */
export const looksOf = (walkers: readonly { readonly id: number; readonly name: string }[]): ReadonlyMap<number, Look> => {
  const [jackets, hats] = [new Set<Cloth>(), new Set<Wool>()]
  return new Map([...walkers].sort((a, b) => a.id - b.id).map(({ id, name }) => {
    const own = lookOf(name)
    const look = { ...own, jacket: freeOf(JACKETS, own.jacket, jackets), wool: freeOf(WOOL, own.wool, hats) }
    jackets.add(look.jacket)
    hats.add(look.wool)
    return [id, look] as const
  }))
}
