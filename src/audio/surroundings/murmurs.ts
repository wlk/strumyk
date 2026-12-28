import { clamp01, lerp, smoothstep } from '../../core/math'
import type { Around } from './around'

/** What a murmur is made of: smooth noise, noise that crackles, or a few seconds that repeat, see loops.ts. */
export type LoopName = 'crackle' | 'noise' | 'swarm' | 'taps'

/** Something that is heard all the time, louder or softer. */
export interface Murmur {
  readonly made: LoopName
  readonly filter: 'bandpass' | 'highpass' | 'lowpass'
  readonly q: number
  /** How loud it is, 0..1. Nothing plays while it is close to 0. */
  readonly level: (around: Around) => number
  /** Where the filter stands, hertz. */
  readonly hertz: (around: Around) => number
}

/** Leaves that dried on the tree: none while nothing falls, most of them in autumn. */
const dry = ({ env }: Around): number => 0.75 * smoothstep(0.1, 0.4, env.leafFall)
/** Leaves above the ears that rain falls on, 0..1. Bushes keep theirs longer, but there are fewer. */
const leafy = ({ env, land }: Around): number => land.trees * Math.max(env.foliage, 0.5 * env.understorey)
/** How close any water is, 0..1. Half of it is left at so many metres from a pond. */
const POND_CARRIES = 4
const nearWater = ({ near, land }: Around): number => Math.max(near, 1 / (1 + (land.stillWater / POND_CARRIES) ** 2))
/** Under a roof there is less of the sky's sound, and it is duller. */
const outside = (sky: number, inside: number, outsideValue: number): number => lerp(inside, outsideValue, sky)

/** Whoever sits still hears the wind up there, but a gust is loud enough for everybody. */
const above = ({ crowns, gust }: Around): number => lerp(crowns, 1, clamp01(gust))

/** What goes on all the time. A new one is a line here. By the alphabet. */
export const MURMURS = {
  /** The bright part of the stream, over stones. */
  babble: { made: 'noise', filter: 'bandpass', q: 1.1, level: ({ near, lively }) => 0.045 * near * lively, hertz: ({ speed }) => 1500 + speed * 700 },
  dryLeaves: { made: 'crackle', filter: 'bandpass', q: 0.6, level: (around) => 0.08 * around.land.trees * around.env.foliage * dry(around) * around.gust ** 1.4 * above(around), hertz: ({ gust }) => 3000 + gust * 1000 },
  falls: { made: 'noise', filter: 'lowpass', q: 0.5, level: ({ env, land, speed }) => 0.17 * Math.min(1, land.falls) * (0.7 + 0.3 * Math.min(1, speed)) * (1 - 0.6 * env.ice), hertz: () => 640 },
  grass: { made: 'noise', filter: 'bandpass', q: 0.6, level: ({ env, land, gust }) => 0.035 * land.grass * (1 - env.snowCover) * gust ** 1.3, hertz: ({ gust }) => 3600 + gust * 1600 },
  insects: { made: 'swarm', filter: 'lowpass', q: 0.4, level: ({ env, land, insects }) => 0.006 * insects * Math.max(land.grass, 0.6 * env.foliage * land.trees), hertz: () => 1500 },
  leaves: { made: 'noise', filter: 'bandpass', q: 0.45, level: (around) => 0.05 * around.land.trees * around.env.foliage * (1 - dry(around)) * around.gust ** 1.4 * above(around), hertz: ({ gust }) => 1500 + gust * 1300 },
  /** Rain on the whole forest around. */
  rain: { made: 'noise', filter: 'bandpass', q: 0.35, level: ({ env, sky }) => 0.055 * env.rainRate * outside(sky, 0.35, 1), hertz: ({ sky }) => outside(sky, 900, 2600) },
  rainOnGround: { made: 'crackle', filter: 'bandpass', q: 0.5, level: (around) => 0.06 * around.env.rainRate * around.sky * (1 - 0.7 * leafy(around)) * (1 - around.env.snowCover), hertz: () => 900 },
  /** Close to the ears and soft. */
  rainOnHood: { made: 'taps', filter: 'lowpass', q: 0.4, level: ({ env, sky, onFoot }) => (onFoot ? 0.018 * env.rainRate * smoothstep(0.4, 0.8, sky) : 0), hertz: () => 1300 },
  rainOnLeaves: { made: 'crackle', filter: 'bandpass', q: 0.5, level: (around) => 0.045 * around.env.rainRate * around.sky * leafy(around), hertz: () => 3400 },
  rainOnWater: { made: 'crackle', filter: 'bandpass', q: 0.9, level: (around) => 0.06 * around.env.rainRate * around.sky * nearWater(around) * (1 - around.env.ice), hertz: () => 1700 },
  stream: { made: 'noise', filter: 'bandpass', q: 0.5, level: ({ near, lively }) => 0.1 * near * lively, hertz: ({ speed }) => 520 + speed * 320 },
  /** Wind in twigs without leaves is thin and hollow. */
  twigs: { made: 'noise', filter: 'bandpass', q: 1.8, level: (around) => 0.07 * around.land.trees * (1 - around.env.foliage) ** 2 * around.gust ** 2 * above(around), hertz: ({ gust }) => 600 + gust * 650 },
  /** The wind itself, over everything. It is never quite still in a forest. */
  wind: { made: 'noise', filter: 'lowpass', q: 0.4, level: (around) => (0.015 + around.gust * 0.13) * above(around), hertz: ({ gust }) => 220 + gust * 520 },
} as const satisfies Readonly<Record<string, Murmur>>
export type MurmurName = keyof typeof MURMURS
