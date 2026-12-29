import { clamp, lerp } from './math'

/** The entries of a table: from where to where, and how far apart. */
export interface Span { readonly from: number; readonly to: number; readonly step: number }

/** Reads a table at any place: evenly from one entry to the next, and beyond its ends as it is there. */
export const readerOf = (table: Float64Array, span: Pick<Span, 'from' | 'step'>): ((x: number) => number) => {
  // The end lies a little before the last entry, so that there is always a next one. Constants, unlike parameters, become part of the compiled code.
  const [entries, from, step, end] = [table, span.from, span.step, table.length - 1.001]
  return (x) => {
    const at = clamp((x - from) / step, 0, end)
    const n = Math.floor(at)
    return lerp(entries[n]!, entries[n + 1]!, at - n)
  }
}

/** What a function gives, worked out beforehand: for those that are asked for millions of times. */
export const tabled = (span: Span, f: (x: number) => number): ((x: number) => number) => {
  const { from, to, step } = span
  return readerOf(Float64Array.from({ length: Math.round((to - from) / step) + 1 }, (_, n) => f(from + n * step)), span)
}

/** An entry of a list, or the end that is closer if there is none with this number. */
export const nearestIn = <T>(list: ArrayLike<T>, n: number): T => list[clamp(n, 0, list.length - 1)]!
