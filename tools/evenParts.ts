import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { BaseSequencer, type TestSpecification } from 'vitest/node'

/** How long a test takes for each of its characters, as a guess: one that grows the whole forest, one that needs the engine, and any other. */
const COSTS = [{ if: /new Simulation\(/, cost: 50 }, { if: /loadRapier/, cost: 20 }, { if: /^/, cost: 1 }] as const

/** The texts of a file and of the helpers in its folder that it brings along. */
const withHelpers = (file: string, seen: ReadonlySet<string> = new Set()): ReadonlyMap<string, string> => {
  if (seen.has(file)) return new Map()
  const text = readFileSync(file, 'utf8')
  const helpers = [...text.matchAll(/from '(\.\/[^']+)'/g)].map(([, name]) => resolve(dirname(file), `${name}.ts`))
  const all = new Set([...seen, file])
  return new Map([[file, text] as const, ...helpers.flatMap((helper) => [...withHelpers(helper, all)])])
}

/** About how long a file with tests takes, compared with others. */
export const weigh = (file: string): number => {
  const texts = withHelpers(file)
  const { cost } = COSTS.find(({ if: pattern }) => [...texts.values()].some((text) => pattern.test(text)))!
  return texts.get(file)!.length * cost
}

/** Each file goes where there is least to do so far, and the heaviest go first. */
export const inParts = (files: readonly string[], weight: (file: string) => number, count: number): readonly (readonly string[])[] => {
  const parts = Array.from({ length: count }, () => ({ load: 0, files: [] as string[] }))
  const loads = files.map((file) => ({ file, load: weight(file) }))
  for (const { file, load } of loads.sort((a, b) => b.load - a.load || (a.file < b.file ? -1 : 1))) {
    const least = parts.reduce((best, part) => (part.load < best.load ? part : best))
    least.files.push(file)
    least.load += load
  }
  return parts.map(({ files: names }) => names)
}

/**
 * Divides the tests for CI, where several computers share them (`--shard`). Vitest itself gives each part as many files as the others:
 * once one of them had three times as much to do as another, and was cut off at the time limit.
 */
export class EvenParts extends BaseSequencer {
  override shard(files: TestSpecification[]): Promise<TestSpecification[]> {
    const { index, count } = this.ctx.config.shard!
    const mine = new Set(inParts(files.map(({ moduleId }) => moduleId), weigh, count)[index - 1])
    return Promise.resolve(files.filter(({ moduleId }) => mine.has(moduleId)))
  }
}
