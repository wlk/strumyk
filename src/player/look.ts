import { createRandom, pick, seedOf } from '../core/random'

/** A colour of cloth as the light finds it where it is worn most: red, green and blue, 0..1, before any light. */
export type Cloth = readonly [red: number, green: number, blue: number]

/** What tells one walker from another at a distance. */
export interface Look { readonly jacket: Cloth; readonly trousers: Cloth }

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

/** Looks are their own sequence: another use of names must not change what anybody wears. */
const LOOK_SEED = 5179

/** What somebody of this name wears. Without a name it is what the photos show. */
export const lookOf = (name: string): Look => {
  if (name === '') return { jacket: JACKETS[0]!, trousers: TROUSERS[0]! }
  const random = createRandom(seedOf(name) ^ LOOK_SEED)
  return { jacket: pick(random, JACKETS), trousers: pick(random, TROUSERS) }
}

/**
 * What everybody in a room wears. The jacket is what others know a walker by, so no two wear the same: whoever has
 * the lower number keeps that of their name, the other takes the next one that is free. All computers of a room find
 * the same, because they know the same numbers and names.
 */
export const looksOf = (walkers: readonly { readonly id: number; readonly name: string }[]): ReadonlyMap<number, Look> => {
  const taken = new Set<Cloth>()
  return new Map([...walkers].sort((a, b) => a.id - b.id).map(({ id, name }) => {
    const { jacket, trousers } = lookOf(name)
    const from = JACKETS.indexOf(jacket)
    // More walkers than jackets do not fit into a room. If they ever do, some look alike.
    const worn = JACKETS.map((_, n) => JACKETS[(from + n) % JACKETS.length]!).find((cloth) => !taken.has(cloth)) ?? jacket
    taken.add(worn)
    return [id, { jacket: worn, trousers }] as const
  }))
}
