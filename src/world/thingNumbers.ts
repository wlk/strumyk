import { lerp } from '../core/math'
import { createRandom } from '../core/random'
import { OLD_SHAPES } from './kinds'
import type { ItemSpawn, Layout } from './layout'

/** What a thing is, wherever it lies. */
export type Thing = Pick<ItemSpawn, 'id' | 'kind' | 'scale' | 'variant'>
type Things = Pick<Layout, 'items'>

/** Stones that lie nowhere until somebody asks for them, see `game/systems/spareStones.ts`. */
export const SPARE_STONES = 800
/**
 * What each of them looks like follows from its number: players of a room only tell each other the number, and a saved walk keeps
 * no more. Sizes go from a stone for one hand to one for both, and small ones are more common. Only the angular shapes: a heap of round ones rolls apart.
 */
const LOOKS = { seed: 90210, scale: [0.58, 1], small: 1.4 } as const

/** Every thing has a number. First come the loose things of the forest, then the shovel, then the spare stones. */
export const shovelIn = ({ items }: Things): number => items.length
export const spareIn = (things: Things, n: number): number => shovelIn(things) + 1 + n
export const countOfThings = (things: Things): number => spareIn(things, SPARE_STONES)
export const isSpareStone = (things: Things, id: number): boolean => Number.isInteger(id) && id > shovelIn(things) && id < countOfThings(things)

const spareStone = (id: number, n: number): Thing => {
  const random = createRandom(LOOKS.seed + n)
  return { id, kind: 'rock', variant: Math.floor(random() * OLD_SHAPES.rock), scale: lerp(...LOOKS.scale, random() ** LOOKS.small) }
}

/** What has this number, or null if nothing does. */
export const thingOf = (things: Things, id: number): Thing | null => {
  if (id === shovelIn(things)) return { id, kind: 'shovel', variant: 0, scale: 1 }
  return isSpareStone(things, id) ? spareStone(id, id - spareIn(things, 0)) : things.items[id] ?? null
}

export const spareStones = (things: Things): readonly Thing[] => Array.from({ length: SPARE_STONES }, (_, n) => thingOf(things, spareIn(things, n))!)
