import type { Voice } from './fauna'
import type { Season, Settings, Weather } from './settings'

/** Frogs of northern Poland: a brown one that comes to the water in spring, and the green ones that stay at it all summer. */
export const FROG_KINDS = ['moorFrog', 'waterFrog'] as const satisfies readonly Voice[]
export type FrogKind = (typeof FROG_KINDS)[number]
/** Every body that can be drawn: for a few days in spring the males of the moor frog are blue. */
export const FROG_LOOKS = ['moorFrog', 'moorFrogBlue', 'waterFrog'] as const
export type FrogLook = (typeof FROG_LOOKS)[number]

/** The frogs of a season. */
export interface FrogLife {
  readonly kind: FrogKind
  /** So many at most are around a player, together with those who hide in the water. */
  readonly most: number
  /** Mean seconds until another one is there, as long as there are fewer. */
  readonly every: number
  /** Share of males, and of blue ones among these. */
  readonly males: number
  readonly blue: number
  /** How often one of them calls in a minute as long as nobody disturbs it. 0: it is not their time. */
  readonly calls: number
  /** Clumps of spawn float in shallow water. */
  readonly spawn: boolean
}

interface FrogSeason extends FrogLife { /** Weather in which they are out. Missing: in any but snow. */ readonly needs?: readonly Weather[] }

/** Seasons that are missing: they sleep in the ground and at the bottom of ponds. */
const YEAR: Readonly<Partial<Record<Season, FrogSeason>>> = {
  // Mostly males, who come first and wait for the others.
  spring: { kind: 'moorFrog', most: 6, every: 1.2, males: 0.75, blue: 0.4, calls: 8, spawn: true },
  summer: { kind: 'waterFrog', most: 7, every: 1.2, males: 0.5, blue: 0, calls: 4.5, spawn: false },
  // One that is still on its way through the wet leaves.
  autumn: { kind: 'moorFrog', most: 1, every: 240, males: 0.5, blue: 0, calls: 0, spawn: false, needs: ['fog', 'rain'] },
}

/** How lively they are. Rain suits them all, and the green ones like the sun as well. */
const LIVELY: Readonly<Record<FrogKind, Readonly<Record<Weather, number>>>> = {
  moorFrog: { clear: 0.75, overcast: 1, fog: 1, rain: 1.35, snow: 0 },
  waterFrog: { clear: 1, overcast: 0.85, fog: 0.85, rain: 1.2, snow: 0 },
}

/** Whether it is the time of a frog that looks like this: in autumn the males of the moor frog are as brown as all others. */
export const isTimeOf = ({ kind, look }: { readonly kind: FrogKind; readonly look: FrogLook }, life: FrogLife | null): boolean =>
  kind === life?.kind && (look !== 'moorFrogBlue' || life.blue > 0)

/** Null where nobody is about. */
export const frogsIn = ({ season, weather }: Pick<Settings, 'season' | 'weather'>): FrogLife | null => {
  const found = YEAR[season]
  if (!found) return null
  const { needs, ...life } = found
  const lively = LIVELY[life.kind][weather]
  if (lively === 0 || !(needs?.includes(weather) ?? true)) return null
  return { ...life, most: Math.max(1, Math.round(life.most * lively)), every: life.every / lively, calls: life.calls * lively }
}
