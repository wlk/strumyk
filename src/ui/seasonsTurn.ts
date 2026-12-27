import { SEASONS, type Season } from '../config/settings'

/** Every season stays this long, seconds. Loading takes five to ten: long enough for two or three of them. */
export const SEASON_LASTS = 2.4
/** How much of that it blends into the next one, seconds. */
export const FADE = 1.5

/** The whole year, beginning with this season. */
export const yearFrom = (season: Season): readonly Season[] => {
  const first = SEASONS.indexOf(season)
  return [...SEASONS.slice(first), ...SEASONS.slice(0, first)]
}

interface Moment { readonly offset: number; readonly opacity: number }

/**
 * How opaque picture `n` of `count` is through the year. Number 0 is always opaque, and each one lies on top of those
 * before it and fades in over them: two half transparent pictures would let the ground through, and the forest would
 * flicker darker at every change.
 */
export const fadeOf = (n: number, count: number): readonly Moment[] => {
  const at = (seasons: number, opacity: number): Moment => ({ offset: seasons / count, opacity })
  const fade = FADE / SEASON_LASTS
  const last = count - 1
  return [
    at(0, 0), at(n - fade, 0), at(n, 1),
    // The last one fades out and shows the first, so those between must be gone by then. They go while it hides them,
    // and not at a stroke: should the last one be missing, this is seen.
    ...(n === last ? [at(count - fade, 1)] : [at(last, 1), at(count - fade, 0)]),
    at(count, 0),
  ]
}

/**
 * When picture `n` joins a year that has gone on for `elapsed` seconds, as the delay of its animation in seconds. Below
 * zero it is in the middle of its year already. A picture that comes too late for its season waits for the next year
 * instead of appearing at a stroke.
 */
export const joinsAfter = (n: number, count: number, elapsed: number): number => {
  const year = SEASON_LASTS * count
  const now = elapsed % year
  return now <= SEASON_LASTS * n - FADE ? -now : year - now
}
