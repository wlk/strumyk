/** Something that is used up and comes back with time: so much a second, and never more than `most`. */
export interface Refill { readonly perSecond: number; readonly most: number }

/** What is left of it after `seconds` in which none was used. */
export const refilled = (left: number, seconds: number, { perSecond, most }: Refill): number =>
  Math.min(most, left + Math.max(0, seconds) * perSecond)
