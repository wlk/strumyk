import { mean } from '../src/core/math'

/** Numbers from one to another, so far apart. */
export const steps = (from: number, to: number, by: number): readonly number[] => Array.from({ length: Math.floor((to - from) / by) + 1 }, (_, n) => from + n * by)
/** Between the least and the most of them. */
export const range = (values: readonly number[]): number => Math.max(...values) - Math.min(...values)
/** How far they lie from their mean: the standard deviation. */
export const spread = (values: Iterable<number>): number => {
  const all = [...values]
  const middle = mean(all)
  return Math.sqrt(mean(all.map((v) => (v - middle) ** 2)))
}
