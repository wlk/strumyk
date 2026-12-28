import { smoothstep } from '../../core/math'
import { between, type Random } from '../../core/random'
import type { Around } from './around'
import type { FoleyName } from './foley'

/** Something that is heard now and then. */
export interface Happening {
  readonly sound: FoleyName
  /** How often it comes in a minute. */
  readonly perMinute: (around: Around) => number
  /** How far away, metres. */
  readonly distance: readonly [nearest: number, farthest: number]
  /** How loud it is close by. */
  readonly loudness: number
  /** Comes from where that water is, not from anywhere. */
  readonly from?: 'pond' | 'stream'
  /** Flies past, from one side to the other. */
  readonly passes?: boolean
}

/** 1 beside still water, 0 from `far` metres on. */
const beside = ({ land }: Around, close: number, far: number): number => 1 - smoothstep(close, far, land.stillWater)
/** Falls from twigs: wet trees let go of drops, but in the rain itself nobody tells them apart, and frost holds them. */
const dripping = ({ env, wetTrees }: Around): number => smoothstep(0.1, 0.6, wetTrees) * (1 - 0.8 * env.rainRate) * (1 - env.snowCover)

/** What happens now and then. A new one is a line here, and its sound one in foley.ts. By the alphabet. */
export const HAPPENINGS = {
  bumblebee: { sound: 'bumblebee', perMinute: ({ land, insects, gust }) => 1.6 * insects * Math.max(land.grass, 1 - land.trees, 0.25) * (1 - smoothstep(0.4, 0.9, gust)), distance: [1.5, 5], loudness: 0.05, passes: true },
  /** A trunk that leans on another one. */
  creak: { sound: 'creak', perMinute: ({ land, gust }) => 2.4 * land.trees * smoothstep(0.35, 1.1, gust), distance: [6, 26], loudness: 0.1 },
  drip: { sound: 'drip', perMinute: (around) => 16 * around.land.trees * dripping(around), distance: [1.5, 9], loudness: 0.05 },
  gurgle: { sound: 'gurgle', perMinute: ({ near, lively }) => 14 * near * lively, distance: [1.5, 5], loudness: 0.05, from: 'stream' },
  iceSong: { sound: 'iceSong', perMinute: (around) => 1.6 * smoothstep(0.2, 0.6, around.env.ice) * beside(around, 8, 45), distance: [15, 60], loudness: 0.16, from: 'pond' },
  /** Ice grows along the banks first, and then nothing laps there any more. */
  lap: { sound: 'lap', perMinute: (around) => 26 * (0.45 + 0.9 * around.gust) * beside(around, 1.5, 12) * (1 - smoothstep(0.1, 0.5, around.env.ice)), distance: [1.5, 9], loudness: 0.05, from: 'pond' },
  /** A dry leaf finds its way through the twigs. */
  leafLands: { sound: 'leafLands', perMinute: ({ env, land }) => 8 * land.trees * env.leafFall * (1 - 0.6 * env.wetness) * (1 - env.snowCover) ** 2, distance: [1, 6], loudness: 0.03 },
  /** Acorns and beech nuts. */
  nut: { sound: 'nut', perMinute: ({ env, land }) => 2.4 * land.trees * env.leafFall * (0.25 + env.foliage) * (1 - env.snowCover), distance: [3, 15], loudness: 0.07 },
  snowSlide: { sound: 'snowSlide', perMinute: ({ env, land, gust }) => 1.2 * land.trees * smoothstep(0.3, 0.8, env.snowCover) * (0.7 + 0.6 * gust), distance: [4, 18], loudness: 0.12 },
  /** Somebody else is in the forest, far away. */
  twig: { sound: 'twig', perMinute: ({ land }) => 0.4 * land.trees, distance: [18, 45], loudness: 0.22 },
  wallDrip: { sound: 'wallDrip', perMinute: ({ env, land }) => 8 * land.walls * (0.5 + 0.5 * env.wetness) * (1 - env.snowCover), distance: [2, 10], loudness: 0.05 },
} as const satisfies Readonly<Record<string, Happening>>
export type HappeningName = keyof typeof HAPPENINGS
const NAMES = Object.keys(HAPPENINGS) as readonly HappeningName[]

/** One of them, now: how far away and in which direction, radians from +x to +z. */
export interface Happened { readonly name: HappeningName; readonly distance: number; readonly angle: number }

/** Time that passed while nobody listened does not count, seconds. */
const LONGEST = 1
/** Shortest pause between two of a kind, in parts of the usual one. */
const LEAST_PAUSE = 0.25
/** What comes from the water comes from this far to both sides of where it is nearest, radians. */
const SHORE = 1.1

/** Decides what is heard when. */
export class Happenings {
  /** Usual pauses that are left until the next one of each kind: with a higher rate they pass faster. */
  private waiting: Readonly<Record<HappeningName, number>>

  constructor(private readonly random: Random) {
    this.waiting = Object.fromEntries(NAMES.map((name) => [name, this.pause() * random()])) as Record<HappeningName, number>
  }

  /** Call often: `seconds` have passed since the last time. */
  next(seconds: number, around: Around): readonly Happened[] {
    const passed = Math.min(LONGEST, seconds) / 60
    const left = NAMES.map((name) => [name, this.waiting[name] - passed * HAPPENINGS[name].perMinute(around)] as const)
    this.waiting = Object.fromEntries(left.map(([name, pauses]) => [name, pauses > 0 ? pauses : this.pause()])) as Record<HappeningName, number>
    return left.filter(([, pauses]) => pauses <= 0).map(([name]) => this.happen(name, around))
  }

  private pause(): number { return LEAST_PAUSE + (1 - LEAST_PAUSE) * -Math.log(1 - this.random()) }

  private happen(name: HappeningName, { land }: Around): Happened {
    const { distance, from }: Happening = HAPPENINGS[name]
    const angle = from ? (from === 'pond' ? land.pondSide : land.waterSide) + between(this.random, -SHORE, SHORE) : this.random() * 2 * Math.PI
    return { name, distance: between(this.random, ...distance), angle }
  }
}
