import { MUSHROOMS, type MushroomKind } from '../../config/mushrooms'
import type { Vec3 } from '../../core/math'
import { between, type Random } from '../../core/random'

/** One fruit body. How it looks follows from its kind, its size and its seed. */
export interface Mushroom {
  readonly kind: MushroomKind
  /** Where it comes out of the soil or out of the wood. */
  readonly at: Vec3
  /** The direction in which it leaves it. */
  readonly out: Vec3
  /** 1 is an ordinary grown one of its kind. */
  readonly size: number
  /** Those whose rank is below the share of the season are up, see `EnvironmentState.mushrooms`. */
  readonly rank: number
  readonly seed: number
  /** Stands in the soil and goes with it when somebody digs. */
  readonly soil: boolean
}

export interface Family { readonly kind: MushroomKind; readonly rank: number }

/** The highest rank stays below 1, so that every mushroom gets its full size in its best season. */
const RANKS = { family: 0.74, member: 0.12 } as const

/** A family comes up together: one of them alone would be left over in a poor season. */
const foundFamily = (kind: MushroomKind, random: Random): Family => ({ kind, rank: random() * RANKS.family })

/** How a kind grows wherever it finds its place. */
export interface Habit {
  readonly kind: MushroomKind
  /** The least and the most in a family. */
  readonly members: readonly [number, number]
  /** Where they come up, metres from the middle of the family. */
  readonly spread: (count: number, random: Random) => readonly Offset[]
  /** Leans outward this much at the edge of the family, like the stems of a tuft. */
  readonly splay?: number
}
/** A family and where its members come up. `reach`: how far the outermost one is from the middle, metres. */
export interface Gathering { readonly family: Family; readonly offsets: readonly Offset[]; readonly reach: number }

export const gather = ({ kind, members, spread }: Habit, random: Random): Gathering => {
  const family = foundFamily(kind, random)
  const offsets = spread(Math.round(between(random, ...members)), random)
  return { family, offsets, reach: Math.max(0.01, ...offsets.map(([a, b]) => Math.hypot(a, b))) }
}

export const member = ({ kind, rank }: Family, at: Vec3, out: Vec3, size: number, soil: boolean, random: Random): Mushroom =>
  ({ kind, at, out, size, soil, rank: rank + random() * RANKS.member, seed: Math.floor(random() * 2 ** 31) })

/** One comes up while the share of its season rises by this much above its rank. */
export const GROWS_OVER = 0.12

/** Whether it has grown to more than half its size, so that somebody can find it. `up` is `EnvironmentState.mushrooms`. */
export const isUp = ({ kind, rank }: Family, up: readonly number[]): boolean => rank + GROWS_OVER / 2 < up[MUSHROOMS.indexOf(kind)]!

export type Offset = readonly [a: number, b: number]

/** How many of an expected number there are here: 2.3 becomes 2, and 3 in three of ten places. */
export const roughly = (expected: number, random: Random): number => Math.floor(expected + random())

const GOLDEN_ANGLE = 2.39996

/** Close together and evenly around a middle, like the stems of a tuft. */
export const tuft = (count: number, radius: number, random: Random): readonly Offset[] =>
  Array.from({ length: count }, (_, n) => {
    const angle = n * GOLDEN_ANGLE + between(random, -0.3, 0.3)
    const out = radius * Math.sqrt((n + 0.3) / count)
    return [Math.cos(angle) * out, Math.sin(angle) * out]
  })

/** Loosely spread, with at least `apart` between any two. There can be fewer than wanted. */
export const scattered = (count: number, radius: number, apart: number, random: Random): readonly Offset[] => {
  const places: Offset[] = []
  for (let tries = 0; tries < count * 6 && places.length < count; tries++) {
    const [angle, out] = [random() * Math.PI * 2, radius * Math.sqrt(random())]
    const place = [Math.cos(angle) * out, Math.sin(angle) * out] as const
    if (places.every(([a, b]) => Math.hypot(a - place[0], b - place[1]) > apart)) places.push(place)
  }
  return places
}

/** A piece of a fairy ring. The threads in the soil grow outward from one spot and fruit at their ends. */
export const ring = (count: number, apart: number, random: Random): readonly Offset[] => {
  const radius = between(random, 0.7, 1.5)
  const start = random() * Math.PI * 2
  return Array.from({ length: count }, (_, n) => {
    const angle = start + (n * apart * between(random, 0.8, 1.2)) / radius
    const out = radius + between(random, -0.07, 0.07)
    return [Math.cos(angle) * out, Math.sin(angle) * out]
  })
}
