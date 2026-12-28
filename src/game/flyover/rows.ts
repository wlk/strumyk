import { clamp, lerp } from '../../core/math'

/** The highest value within `reach` places to both sides. */
export const raised = (values: Float64Array, reach: number): Float64Array => values.map((_, n) => {
  let most = -Infinity
  for (let m = Math.max(0, n - reach); m <= Math.min(values.length - 1, n + reach); m++) most = Math.max(most, values[m]!)
  return most
})

/** The mean over `reach` places to both sides. Beyond the ends the row goes on as it is there. */
export const evened = (values: Float64Array, reach: number): Float64Array => values.map((_, n) => {
  let sum = 0
  for (let m = n - reach; m <= n + reach; m++) sum += values[Math.min(values.length - 1, Math.max(0, m))]!
  return sum / (2 * reach + 1)
})

/** A value of a row at a place between two of its entries. */
export const along = (values: Float64Array, at: number): number => {
  const n = Math.min(values.length - 2, Math.max(0, Math.floor(at)))
  return lerp(values[n]!, values[n + 1]!, clamp(at - n, 0, 1))
}

/**
 * The same as a curve without corners, which also changes its bend without a jump: a cubic B-spline. It passes the entries at a
 * tiny distance instead of through them, and nothing jerks from one to the next.
 */
export const bent = (values: Float64Array, at: number): number => {
  const n = Math.min(values.length - 2, Math.max(0, Math.floor(at)))
  const t = clamp(at - n, 0, 1)
  const [b, c] = [values[n]!, values[n + 1]!]
  // Beyond its ends the row goes straight on, or the curve would stop there at a stroke.
  const [a, d] = [values[n - 1] ?? 2 * b - c, values[n + 2] ?? 2 * c - b]
  return ((1 - t) ** 3 * a + (3 * t ** 3 - 6 * t ** 2 + 4) * b + (1 + 3 * t + 3 * t ** 2 - 3 * t ** 3) * c + t ** 3 * d) / 6
}

/** Puts a thing into the list of its cell. Only for tables that are filled once, while they are made. */
export const collect = <T>(cells: Map<number, T[]>, cell: number, thing: T): void => {
  const known = cells.get(cell)
  if (known) known.push(thing)
  else cells.set(cell, [thing])
}
