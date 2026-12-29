import { constants } from './constants'

/** So many results are kept, as a power of two. */
const KEPT = constants({ bits: 4, count: 16 })
/** Scatters numbers over the places, so that neighbours do not push each other out. An odd number of this size mixes the bits well. */
const SCATTER = constants({ parts: 4096, by: 0x9e3779b1 })

/**
 * Keeps the last results of a function of one number, for one that takes long and is asked for the same number again and again:
 * the ground is looked at in rows across the stream, and for its slopes also a little before and behind each row.
 */
export const remembered = <T>(f: (x: number) => T): ((x: number) => T) => {
  const known = new Float64Array(KEPT.count).fill(NaN)
  const results = new Array<T>(KEPT.count)
  return (x) => {
    const place = Math.imul(x * SCATTER.parts, SCATTER.by) >>> (32 - KEPT.bits)
    if (known[place] !== x) {
      results[place] = f(x)
      known[place] = x
    }
    return results[place]!
  }
}
