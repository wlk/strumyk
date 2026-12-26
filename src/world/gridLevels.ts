/** From these distances on, metres, the ground is drawn with every 2nd and every 4th point. */
export const LEVELS = [24, 56] as const

export const levelAt = (distance: number): number => LEVELS.filter((from) => distance >= from).length

export interface Strip {
  /** Points along the stream and across it. */
  readonly rows: number
  readonly columns: number
  /** First and last of the evenly spaced columns. Outside of them the steps are wide already. */
  readonly even: readonly [number, number]
  readonly level: number
  /** Levels of the neighbours; at least the own level. */
  readonly before: number
  readonly after: number
}

/** The columns that are used on a level. */
export const gridStops = (columns: number, [first, last]: readonly [number, number], level: number): number[] => {
  const step = 2 ** level
  return Array.from({ length: columns }, (_, k) => k).filter((k) => k <= first || k >= last || (k - first) % step === 0)
}

/**
 * Triangles of one strip of the ground. Where a neighbour is coarser, the border row only uses the
 * neighbour's points: otherwise the sky would show through cracks between the two.
 */
export const stripIndex = ({ rows, columns, even, level, before, after }: Strip): Uint32Array => {
  const step = 2 ** level
  const stops = gridStops(columns, even, level)
  const snapTo = (coarser: number): number[] => {
    const allowed = gridStops(columns, even, coarser)
    return stops.map((k) => allowed.findLast((a) => a <= k)!)
  }
  const [first, last] = [snapTo(before), snapTo(after)]
  const lines = Array.from({ length: Math.ceil((rows - 1) / step) + 1 }, (_, i) => Math.min(i * step, rows - 1))
  const index: number[] = []
  const add = (a: number, b: number, c: number): void => { if (a !== b && b !== c && a !== c) index.push(a, b, c) }
  for (let i = 0; i < lines.length - 1; i++) {
    const near = i === 0 ? first : stops
    const far = i === lines.length - 2 ? last : stops
    const [r0, r1] = [lines[i]! * columns, lines[i + 1]! * columns]
    for (let n = 0; n < stops.length - 1; n++) {
      const [a, b, c, d] = [r0 + near[n]!, r0 + near[n + 1]!, r1 + far[n]!, r1 + far[n + 1]!]
      add(a, b, c)
      add(b, d, c)
    }
  }
  return Uint32Array.from(index)
}
