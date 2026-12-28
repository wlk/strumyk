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

/** The same with a bend through the entries instead of a corner at each: the curve of Catmull and Rom. */
export const bent = (values: Float64Array, at: number): number => {
  const n = Math.min(values.length - 2, Math.max(0, Math.floor(at)))
  const t = clamp(at - n, 0, 1)
  const [a, b, c, d] = [values[Math.max(0, n - 1)]!, values[n]!, values[n + 1]!, values[Math.min(values.length - 1, n + 2)]!]
  return b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)))
}

/** Puts a thing into the list of its cell. Only for tables that are filled once, while they are made. */
export const collect = <T>(cells: Map<number, T[]>, cell: number, thing: T): void => {
  const known = cells.get(cell)
  if (known) known.push(thing)
  else cells.set(cell, [thing])
}
