/** Most pieces in one column. More than a stream and a puddle on each side are rare. */
const MOST = 6
/** Pieces with fewer dry rows between them than this are one: the picture goes on a little beyond the water, and nothing may be drawn twice. */
const APART = 5

/**
 * Between which rows there is water in every column of the map: the stream, and separate puddles beside it. Buffers are edited in
 * place, because the map is written 30 times a second.
 */
export class Bands {
  private readonly counts: Uint8Array
  /** First and last row of each piece, in turn, from the lowest rows up. */
  private readonly ends: Int16Array

  constructor(readonly columns: number) {
    this.counts = new Uint8Array(columns)
    this.ends = new Int16Array(columns * MOST * 2)
  }

  clear(): void { this.counts.fill(0) }
  empty(n: number): void { this.counts[n] = 0 }
  count(n: number): number { return this.counts[n]! }
  from(n: number, m: number): number { return this.ends[(n * MOST + m) * 2]! }
  to(n: number, m: number): number { return this.ends[(n * MOST + m) * 2 + 1]! }

  /** There is water in rows from..to of column n as well. Nothing if `to` comes before `from`. */
  add(n: number, from: number, to: number): void {
    if (to < from) return
    const { counts, ends } = this
    const base = n * MOST * 2
    const count = counts[n]!
    let first = 0
    while (first < count && ends[base + first * 2 + 1]! + APART < from) first++
    let after = first
    while (after < count && ends[base + after * 2]! - APART <= to) after++
    if (after === first && count === MOST) {
      // No room: the piece joins the one before it, or the first one.
      const m = Math.max(0, first - 1)
      ends[base + m * 2] = Math.min(ends[base + m * 2]!, from)
      ends[base + m * 2 + 1] = Math.max(ends[base + m * 2 + 1]!, to)
      return
    }
    // Pieces first..after-1 and the new one become one piece.
    const low = after > first ? Math.min(from, ends[base + first * 2]!) : from
    const high = after > first ? Math.max(to, ends[base + after * 2 - 1]!) : to
    ends.copyWithin(base + (first + 1) * 2, base + after * 2, base + count * 2)
    ends[base + first * 2] = low
    ends[base + first * 2 + 1] = high
    counts[n] = count - (after - first) + 1
  }

  /** The map moves on by so many columns: number n is now what n + by was. Nothing is known yet about those that are new. */
  shift(by: number): void {
    const { columns, counts, ends } = this
    const kept = Math.max(0, columns - Math.abs(by))
    const [to, from] = [Math.max(0, -by), Math.max(0, by)]
    counts.copyWithin(to, from, from + kept)
    ends.copyWithin(to * MOST * 2, from * MOST * 2, (from + kept) * MOST * 2)
    counts.fill(0, by > 0 ? kept : 0, by > 0 ? columns : columns - kept)
  }

  /** From now on column n is like that of another map. */
  copy(n: number, other: Bands): void {
    this.empty(n)
    this.addAll(n, other, n, 0)
  }

  /** The pieces of column `m` of another map, each by `wider` rows on both sides. */
  addAll(n: number, other: Bands, m: number, wider: number): void {
    for (let piece = 0; piece < other.count(m); piece++) this.add(n, other.from(m, piece) - wider, other.to(m, piece) + wider)
  }
}
