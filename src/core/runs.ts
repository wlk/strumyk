/** A long row of numbers that are nearly all 0, as pieces: index of the first number, then whole numbers one after the other. */
export type Runs = readonly (readonly number[])[]

/** Collect what is not 0 in the parts from..to-1 of a row. */
export const toRuns = (parts: Iterable<readonly [from: number, to: number]>, valueAt: (i: number) => number): Runs => {
  const runs: number[][] = []
  for (const [from, to] of parts) {
    let run: number[] | null = null
    for (let i = from; i < to; i++) {
      const value = valueAt(i)
      if (value === 0) run = null
      else if (run) run.push(value)
      else runs.push(run = [i, value])
    }
  }
  return runs
}

export const eachInRuns = (runs: Runs, visit: (i: number, value: number) => void): void => {
  for (const [first, ...values] of runs) values.forEach((value, n) => visit(first! + n, value))
}

export interface RunLimits { readonly count: number; readonly least: number; readonly most: number }

/** Runs from outside, or null if they do not fit a row of `count` numbers between `least` and `most`. */
export const parseRuns = (raw: unknown, { count, least, most }: RunLimits): Runs | null => {
  const fits = (run: unknown): boolean => {
    if (!Array.isArray(run) || run.length < 2 || !run.every(Number.isInteger)) return false
    const [first, ...values] = run as readonly number[]
    return first! >= 0 && first! + values.length <= count && values.every((value) => value >= least && value <= most)
  }
  return Array.isArray(raw) && raw.every(fits) ? raw as Runs : null
}
