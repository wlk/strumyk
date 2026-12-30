import { readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { inParts, weigh } from '../tools/evenParts'

const TESTS = fileURLToPath(new URL('.', import.meta.url))
const files = readdirSync(TESTS).filter((name) => name.endsWith('.test.ts')).map((name) => TESTS + name)
const weightOf = (part: readonly string[]): number => part.reduce((sum, file) => sum + weigh(file), 0)

describe('the parts that the tests are divided into on CI', () => {
  it.each([1, 3, 4, 7])('are %d together all files, each of them once', (count) => {
    const parts = inParts(files, weigh, count)
    expect(parts).toHaveLength(count)
    expect(parts.flat().sort()).toEqual([...files].sort())
  })

  it('have about as much to do as each other', () => {
    const weights = inParts(files, weigh, 4).map(weightOf)
    expect(Math.max(...weights)).toBeLessThan(Math.min(...weights) * 1.1)
  })

  it('are the same on every computer, in whatever order the files are found', () => {
    expect(inParts([...files].reverse(), weigh, 4)).toEqual(inParts(files, weigh, 4))
  })

  it('know what takes long: growing a forest, also with the help of another file, and then the engine', () => {
    const [forest, engine, plain] = ['savedWalk', 'slopes', 'grains'].map((name) => `${TESTS}${name}.test.ts`)
    const costs = [forest, engine, plain].map((file) => weigh(file!))
    expect(costs[0]).toBeGreaterThan(costs[1]!)
    expect(costs[1]).toBeGreaterThan(costs[2]! * 5)
  })
})
