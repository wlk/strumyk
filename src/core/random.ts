export type Random = () => number

/** Small seeded generator (mulberry32): the same forest grows on every load. */
export const createRandom = (seed: number): Random => {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** A seed from a text: the same text gives the same sequence everywhere (FNV-1a). */
export const seedOf = (text: string): number => {
  let seed = 0x811c9dc5
  for (let n = 0; n < text.length; n++) seed = Math.imul(seed ^ text.charCodeAt(n), 0x01000193)
  return seed >>> 0
}

export const between = (random: Random, lo: number, hi: number): number => lo + (hi - lo) * random()
export const pick = <T>(random: Random, items: readonly T[]): T => items[Math.floor(random() * items.length)]!
