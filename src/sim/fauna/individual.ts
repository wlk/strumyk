import type { Look } from '../../config/fauna'
import type { Random } from '../../core/random'

/** What makes one animal different from the next of its kind. Parts of the average, unless something else is said. */
export interface Individual {
  readonly size: number
  readonly long: number
  readonly tall: number
  readonly wide: number
  readonly head: number
  readonly ears: number
  readonly tail: number
  readonly antlers: number
  /** How light the coat is. */
  readonly shade: number
  /** Below 0 greyer, above 0 redder, -1..1. */
  readonly warmth: number
  /** How strongly the coat is mottled, 0..1, and where: 0..1. */
  readonly patches: number
  readonly seed: number
  /** Carries its head higher or lower, radians. */
  readonly carriage: number
  /** How lively it moves. */
  readonly tempo: number
  /** How early it takes flight. */
  readonly shyness: number
}

/** The most that is usual around the average, in parts of it. */
interface Variety { readonly size: number; readonly build: number; readonly shade: number; readonly warmth: number; readonly patches: number }

const MAMMAL: Variety = { size: 0.11, build: 0.07, shade: 0.24, warmth: 0.6, patches: 0.6 }
const DEER: Variety = { ...MAMMAL, shade: 0.32, warmth: 0.95 }
const BIRD: Variety = { size: 0.07, build: 0.05, shade: 0.14, warmth: 0.35, patches: 0.35 }
/** Birds with one uniform look. */
const ALIKE: Variety = { ...BIRD, shade: 0.09, warmth: 0.15, patches: 0.2 }
const VARIETY: Readonly<Record<Look, Variety>> = {
  squirrel: { ...MAMMAL, shade: 0.4, warmth: 0.9 }, squirrelDark: { ...MAMMAL, shade: 0.3 }, squirrelWinter: { ...MAMMAL, warmth: 0.9 },
  roeBuck: DEER, roeDoe: DEER, roeWinter: DEER, fawn: MAMMAL,
  boar: { ...MAMMAL, size: 0.17, shade: 0.45, warmth: 1, patches: 0.8 }, boarYoung: { ...MAMMAL, shade: 0.35, warmth: 0.9 }, piglet: { ...MAMMAL, size: 0.14 },
  fox: { ...MAMMAL, shade: 0.35, warmth: 0.7 }, hare: MAMMAL, hedgehog: { ...MAMMAL, size: 0.17, build: 0.1, shade: 0.35 },
  greatTit: BIRD, blueTit: BIRD, blackbird: ALIKE, blackbirdHen: { ...BIRD, shade: 0.25, patches: 0.6 }, jay: BIRD, woodpecker: BIRD, woodpeckerHen: BIRD, bullfinch: BIRD, bullfinchHen: BIRD, kingfisher: ALIKE,
  drake: ALIKE, duck: { ...BIRD, shade: 0.3, warmth: 0.6, patches: 0.8 }, crane: BIRD, craneYoung: { ...BIRD, warmth: 0.6 }, goose: { ...BIRD, shade: 0.2 },
  buzzard: { ...BIRD, shade: 0.45, warmth: 0.6, patches: 0.9 }, buzzardPale: { ...BIRD, shade: 0.25, patches: 1 },
}

/** -1..1, mostly near 0: most animals are close to the average, few are far from it. */
const bell = (random: Random): number => (random() + random() + random()) * (2 / 3) - 1

export const individual = (random: Random, look: Look): Individual => {
  const { size, build, shade, warmth, patches } = VARIETY[look]
  const about = (much: number): number => 1 + bell(random) * much
  return {
    size: about(size), long: about(build), tall: about(build), wide: about(build * 1.6), head: about(build * 1.2), ears: about(0.18), tail: about(0.16), antlers: about(0.55),
    shade: about(shade), warmth: bell(random) * warmth, patches: random() * patches, seed: random(),
    carriage: bell(random) * 0.22, tempo: about(0.22), shyness: about(0.5),
  }
}
