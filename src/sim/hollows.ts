import type { Area } from '../world/ground'

/** The ground as cells in columns: index = i * nz + k, the grid of the water. */
export interface Field {
  readonly nx: number
  readonly nz: number
  readonly cell: number
  readonly bed: Float32Array
  /** Where water runs away by itself: in the bed of the stream. It also does beyond the first and the last row. */
  readonly isOutlet: (i: number, k: number) => boolean
}

/** A place that water cannot leave before it stands as high as the brim. */
export interface Hollow {
  /** All cells below the brim, the lowest first. */
  readonly cells: Int32Array
  /** Where the water runs over, metres. */
  readonly brim: number
  /** What it holds up to the brim, cubic metres, and how large the water is then, square metres. */
  readonly room: number
  readonly area: number
  readonly box: Area
  /** First and last row of every column of the box, in turn. */
  readonly spans: Int16Array
}

/** So many columns are looked at beyond both ends of a stretch. Twice as many while a hollow goes on there, up to `most`. */
const MARGIN = { least: 40, most: 160 } as const
/** Flatter hollows are only the roughness of the ground, metres. */
const SHALLOWEST = 0.01
/** Heights closer than this are the same, metres. */
const SAME = 1e-5

/** Finds hollows, in portions: a stretch of the forest is some thousand cells, and there is little time in one step. */
export class HollowFinder {
  /** How high water would stand on every cell of the stretch if it rained for ever, with a wall beyond both ends. */
  private level = new Float32Array()

  constructor(private readonly field: Field) {}

  /** The hollows that are deepest in one of the columns from..to-1. Every `yield` ends a portion. */
  *find(from: number, to: number): Generator<void, readonly Hollow[]> {
    const { nx } = this.field
    for (let margin: number = MARGIN.least; ; margin *= 2) {
      const [first, last] = [Math.max(0, from - margin), Math.min(nx, to + margin)]
      this.begin(first, last)
      yield
      while (this.sweep(first, last, 1, 1) || this.sweep(first, last, 1, -1)) yield
      const { hollows, goesOn } = this.collect(first, last, from, to)
      if (!goesOn || margin >= MARGIN.most) return hollows
      yield
    }
  }

  /** Everything is under water, only the outlets are not. */
  private begin(first: number, last: number): void {
    const { nz, bed, isOutlet } = this.field
    // A column more at both ends, always full: the walls.
    const size = (last - first + 2) * nz
    if (this.level.length < size) this.level = new Float32Array(size)
    this.level.fill(Infinity, 0, size)
    for (let i = first; i < last; i++) for (let k = 0; k < nz; k++) {
      if (k === 0 || k === nz - 1 || isOutlet(i, k)) this.level[(i - first + 1) * nz + k] = bed[i * nz + k]!
    }
  }

  /**
   * The water falls to the lowest of the four neighbours, or to the ground: once through all cells in one direction, and
   * once back (Planchon and Darboux 2001). Only over the sides, like the water of the stream. Returns whether any fell.
   */
  private sweep(first: number, last: number, alongX: 1 | -1, alongZ: 1 | -1): boolean {
    const forward = this.pass(first, last, alongX, alongZ)
    const back = this.pass(first, last, -alongX as 1 | -1, -alongZ as 1 | -1)
    return forward || back
  }

  private pass(first: number, last: number, alongX: 1 | -1, alongZ: 1 | -1): boolean {
    const { level } = this
    const { nz, bed } = this.field
    const [columns, shift] = [last - first, (first - 1) * nz]
    let fell = false
    for (let n = 0; n < columns; n++) {
      const row = (alongX > 0 ? n + 1 : columns - n) * nz
      for (let m = 1, at = row + (alongZ > 0 ? 1 : nz - 2); m < nz - 1; m++, at += alongZ) {
        const here = level[at]!
        const ground = bed[at + shift]!
        if (here <= ground) continue
        const [a, b, c, d] = [level[at - 1]!, level[at + 1]!, level[at - nz]!, level[at + nz]!]
        const e = a < b ? a : b
        const f = c < d ? c : d
        const least = e < f ? e : f
        const next = least > ground ? least : ground
        if (next >= here) continue
        level[at] = next
        fell = true
      }
    }
    return fell
  }

  /** Cells under water that touch each other are one hollow. `goesOn`: one of them reaches from here to an end of the stretch. */
  private collect(first: number, last: number, from: number, to: number): { readonly hollows: readonly Hollow[]; readonly goesOn: boolean } {
    const { level } = this
    const { nx, nz, bed } = this.field
    const shift = (first - 1) * nz
    const hollows: Hollow[] = []
    let goesOn = false
    for (let c = first * nz; c < last * nz; c++) {
      const brim = level[c - shift]!
      if (brim - bed[c]! <= SAME) continue
      const cells = this.gather(c, first, last)
      const deepest = cells.reduce((lowest, b) => (bed[b]! < bed[lowest]! ? b : lowest))
      const columns = cells.map((b) => Math.floor(b / nz))
      const [i0, i1] = [columns.reduce((least, i) => Math.min(least, i)), columns.reduce((most, i) => Math.max(most, i))]
      if ((i0 === first && first > 0) || (i1 === last - 1 && last < nx)) goesOn ||= i0 < to && i1 >= from
      else if (Math.floor(deepest / nz) >= from && Math.floor(deepest / nz) < to && brim - bed[deepest]! >= SHALLOWEST) hollows.push(this.hollowOf(cells, brim, i0, i1))
    }
    return { hollows, goesOn }
  }

  /** All cells of the hollow around cell c. They count as dry from then on. */
  private gather(c: number, first: number, last: number): number[] {
    const { level } = this
    const { nz, bed } = this.field
    const shift = (first - 1) * nz
    const cells = [c]
    level[c - shift] = bed[c]!
    for (let n = 0; n < cells.length; n++) {
      const here = cells[n]!
      for (const next of [here - 1, here + 1, here - nz, here + nz]) {
        if (next < first * nz || next >= last * nz || level[next - shift]! - bed[next]! <= SAME) continue
        level[next - shift] = bed[next]!
        cells.push(next)
      }
    }
    return cells
  }

  private hollowOf(cells: readonly number[], brim: number, i0: number, i1: number): Hollow {
    const { nz, cell, bed } = this.field
    const spans = new Int16Array((i1 - i0 + 1) * 2)
    for (let n = 0; n < spans.length; n += 2) [spans[n], spans[n + 1]] = [nz, -1]
    let [room, k0, k1] = [0, nz, -1]
    for (const c of cells) {
      const k = c % nz
      const n = (Math.floor(c / nz) - i0) * 2
      spans[n] = Math.min(spans[n]!, k)
      spans[n + 1] = Math.max(spans[n + 1]!, k)
      ;[k0, k1] = [Math.min(k0, k), Math.max(k1, k)]
      room += brim - bed[c]!
    }
    const area = cell * cell
    return { cells: Int32Array.from(cells).sort((a, b) => bed[a]! - bed[b]!), brim, room: room * area, area: cells.length * area, box: { i0, i1, k0, k1 }, spans }
  }
}

/** How high so many cubic metres stand in a hollow: nowhere without any, and at the brim if they do not fit. */
export const levelOf = ({ cells, brim, room }: Hollow, { bed, cell }: Pick<Field, 'bed' | 'cell'>, volume: number): number => {
  if (volume <= 0) return -Infinity
  if (volume >= room) return brim
  // The water covers one cell after the other, the lowest first.
  let left = volume / (cell * cell)
  for (let n = 1; n < cells.length; n++) {
    const [below, above] = [bed[cells[n - 1]!]!, bed[cells[n]!]!]
    const step = n * (above - below)
    if (step >= left) return below + left / n
    left -= step
  }
  return bed[cells[cells.length - 1]!]! + left / cells.length
}
