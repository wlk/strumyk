import { clamp } from '../../core/math'

/** Between which two values each place of a row must stay. */
export interface Bounds { readonly low: Float64Array; readonly high: Float64Array }

/** Rounds of the search. After fewer than these, a row that is squeezed between two bounds still leaves them by a few centimetres. */
const ROUNDS = 400
/** How strongly the bounds hold compared with what is wanted. Only the number of rounds that are needed depends on it. */
const HOLD = 6
/** The weights of four places in a row whose sum is the change of the bend: zero on every parabola. */
const CHANGE_OF_BEND = [-1, 3, -3, 1] as const
const REACH = CHANGE_OF_BEND.length - 1

/** The lower half of the matrix that weighs every place with `own` and every change of the bend with `stiff`, as rows of `REACH + 1`: the diagonal comes last. */
const matrixOf = (count: number, own: number, stiff: number): Float64Array => {
  const rows = new Float64Array(count * (REACH + 1))
  for (let n = 0; n < count; n++) rows[n * (REACH + 1) + REACH] = own
  for (let first = 0; first + REACH < count; first++) for (let a = 0; a <= REACH; a++) for (let b = 0; b <= a; b++) {
    const at = (first + a) * (REACH + 1) + REACH - (a - b)
    rows[at] = rows[at]! + stiff * CHANGE_OF_BEND[a]! * CHANGE_OF_BEND[b]!
  }
  return rows
}

/** Takes the matrix apart into a triangle and its mirror image (Cholesky), in place: with that every further solution is quick. */
const factored = (rows: Float64Array, count: number): Float64Array => {
  const at = (n: number, m: number): number => n * (REACH + 1) + REACH - (n - m)
  for (let n = 0; n < count; n++) for (let m = Math.max(0, n - REACH); m <= n; m++) {
    let sum = rows[at(n, m)]!
    for (let k = Math.max(0, n - REACH); k < m; k++) sum -= rows[at(n, k)]! * rows[at(m, k)]!
    rows[at(n, m)] = n === m ? Math.sqrt(sum) : sum / rows[at(m, m)]!
  }
  return rows
}

/** Solves for `values`, in place. */
const solve = (triangle: Float64Array, values: Float64Array): void => {
  const [count, width] = [values.length, REACH + 1]
  for (let n = 0; n < count; n++) {
    let sum = values[n]!
    for (let k = Math.max(0, n - REACH); k < n; k++) sum -= triangle[n * width + REACH - (n - k)]! * values[k]!
    values[n] = sum / triangle[n * width + REACH]!
  }
  for (let n = count - 1; n >= 0; n--) {
    let sum = values[n]!
    for (let k = n + 1; k <= Math.min(count - 1, n + REACH); k++) sum -= triangle[k * width + REACH - (k - n)]! * values[k]!
    values[n] = sum / triangle[n * width + REACH]!
  }
}

/**
 * The calmest row near the wanted one: among all that stay within the bounds, the one whose bend changes least. What goes
 * up and down again within fewer than `over` places is smoothed away, slower changes stay. Where a bound is in the way,
 * the row begins to give way long before it, as a pilot would who sees it coming.
 *
 * The method goes back and forth between the calm row and the bounds until both agree (alternating directions, ADMM).
 */
export const gliding = (wanted: Float64Array, over: number, bounds?: Bounds): Float64Array => {
  const count = wanted.length
  if (count <= REACH) return wanted
  const stiff = (over / (2 * Math.PI)) ** (2 * REACH)
  if (!bounds) {
    const calm = wanted.slice()
    solve(factored(matrixOf(count, 1, stiff), count), calm)
    return calm
  }
  const { low, high } = bounds
  const triangle = factored(matrixOf(count, 1 + HOLD, stiff), count)
  const [calm, kept, debt] = [wanted.slice(), wanted.map((v, n) => clamp(v, low[n]!, high[n]!)), new Float64Array(count)]
  for (let round = 0; round < ROUNDS; round++) {
    for (let n = 0; n < count; n++) calm[n] = wanted[n]! + HOLD * (kept[n]! - debt[n]!)
    solve(triangle, calm)
    for (let n = 0; n < count; n++) {
      const free = calm[n]! + debt[n]!
      kept[n] = clamp(free, low[n]!, high[n]!)
      debt[n] = free - kept[n]!
    }
  }
  return calm
}
