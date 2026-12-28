import { clamp } from '../core/math'
import { between, type Random } from '../core/random'
import { weathersOf, WEATHERS, type Season, type Weather } from './settings'

/** One weather that came by itself: how strong it is, 0..1, and for how many seconds it stays. */
export interface Spell { readonly weather: Weather; readonly intensity: number; readonly seconds: number }

type Chances = Readonly<Partial<Record<Weather, number>>>

/** What follows a weather, and how much more often than something else. Clouds gather before anything falls out of them, and the sun returns. */
const FOLLOWS: Readonly<Record<Weather, Chances>> = {
  clear: { overcast: 3, fog: 1 },
  overcast: { rain: 3, snow: 3, clear: 1.5, fog: 1 },
  fog: { overcast: 2, clear: 1 },
  rain: { clear: 2, overcast: 1, fog: 1 },
  snow: { clear: 1, overcast: 1 },
}
/** What a season has more or less of. Late autumn has to stay as misty as in the photos. */
const LIKES: Readonly<Record<Season, Chances>> = {
  spring: {},
  summer: { clear: 1.5, fog: 0.3 },
  autumn: { fog: 1.5 },
  lateAutumn: { fog: 2.5, clear: 0.6, snow: 0.3 },
  winter: {},
}
/** Seconds that it stays, at least and at most. A shower is over before somebody who waits for its end has had enough of it. */
const LASTS: Readonly<Record<Weather, readonly [number, number]>> = {
  clear: [240, 480], overcast: [90, 200], fog: [240, 480], rain: [120, 260], snow: [180, 380],
}
/** How strong it is for a player who has left that as it was, 0..1. */
const STRENGTH: Readonly<Record<Weather, readonly [number, number]>> = {
  clear: [0.2, 0.6], overcast: [0.3, 0.7], fog: [0.35, 0.65], rain: [0.25, 0.75], snow: [0.3, 0.8],
}
/** Showers in summer are heavy. */
const SUMMER_RAIN = [0.6, 1] as const
const USUAL = 0.5

/** No spell of this weather is longer, seconds. */
export const longest = (weather: Weather): number => LASTS[weather][1]

/** The weather that comes after this one. `usual` is how strong the player likes the weather, 0..1. */
export const nextSpell = (random: Random, { season, weather }: { readonly season: Season; readonly weather: Weather }, usual: number): Spell => {
  const possible = weathersOf(season)
  const chances = WEATHERS.map((next) => (possible.includes(next) ? (FOLLOWS[weather][next] ?? 0) * (LIKES[season][next] ?? 1) : 0))
  let left = random() * chances.reduce((sum, chance) => sum + chance, 0)
  const next = WEATHERS.find((_, n) => (left -= chances[n]!) < 0) ?? 'overcast'
  const strength = season === 'summer' && next === 'rain' ? SUMMER_RAIN : STRENGTH[next]
  return { weather: next, intensity: clamp(between(random, ...strength) + usual - USUAL, 0, 1), seconds: between(random, ...LASTS[next]) }
}
