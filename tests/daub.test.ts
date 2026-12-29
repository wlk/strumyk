import { describe, expect, it } from 'vitest'
import { length, sub, vec3 } from '../src/core/math'
import { lumpRow, parseLump, parseLumps } from '../src/game/lumpRow'
import { Daub, LUMP, lumpKey, MOST_LUMPS, sizeOf } from '../src/world/daub'

const OUT = vec3(0, 0, 1)
const LOAD = 0.008

describe('mud on wood and stones', () => {
  it('two loads on the same spot are one bigger lump, and no soil is lost', () => {
    const daub = new Daub()
    daub.put(vec3(60, 1, 0), OUT, LOAD)
    daub.put(vec3(60.02, 1, 0), OUT, LOAD)
    expect(daub.count).toBe(1)
    expect(daub.volume()).toBeCloseTo(2 * LOAD, 6)
    daub.put(vec3(61, 1, 0), OUT, LOAD)
    expect(daub.count).toBe(2)
  })

  it('no lump grows without end: the next load lies beside it', () => {
    const daub = new Daub()
    for (let n = 0; n < 12; n++) daub.put(vec3(60, 1, 0), OUT, LOAD)
    expect(daub.count).toBeGreaterThan(1)
    for (const { volume } of daub.all) expect(volume).toBeLessThanOrEqual(LUMP.most + 1e-9)
    expect(daub.volume()).toBeCloseTo(12 * LOAD, 6)
  })

  it('it comes off again, and what is too little to stick comes along', () => {
    const daub = new Daub()
    daub.put(vec3(60, 1, 0), OUT, 2 * LOAD)
    const [lump] = daub.all
    expect(daub.take(lumpKey(lump!), LOAD)).toBeCloseTo(LOAD, 6)
    expect(daub.take(lumpKey(lump!), LOAD * 0.95)).toBeCloseTo(LOAD, 6)
    expect(daub.count).toBe(0)
    expect(daub.take(lumpKey(lump!), LOAD)).toBe(0)
  })

  it('too little of it does not stick, and says so, but makes a lump thicker that is there already', () => {
    const daub = new Daub()
    expect(daub.put(vec3(60, 1, 0), OUT, LUMP.least / 4)).toBe(false)
    expect(daub.count).toBe(0)
    expect(daub.takeChanges()).toHaveLength(0)
    daub.put(vec3(60, 1, 0), OUT, LOAD)
    expect(daub.put(vec3(60, 1, 0), OUT, LUMP.least / 4)).toBe(true)
    expect(daub.volume()).toBeCloseTo(LOAD + LUMP.least / 4, 6)
  })

  it('lies flat on the surface: wider than it is thick', () => {
    const { wide, thick } = sizeOf({ volume: LOAD })
    expect(wide).toBeGreaterThan(1.5 * thick)
    expect((4 / 3) * Math.PI * wide * wide * thick).toBeCloseTo(LOAD, 4)
  })

  it('what two players do at the same time ends the same for both', () => {
    const [mine, theirs] = [new Daub(), new Daub()]
    mine.put(vec3(60, 1, 0), OUT, LOAD)
    theirs.apply(mine.takeChanges())
    mine.put(vec3(60, 1, 0), OUT, LOAD)
    theirs.put(vec3(60.01, 1, 0), OUT, 1.5 * LOAD)
    const [a, b] = [mine.takeChanges(), theirs.takeChanges()]
    mine.apply(b)
    theirs.apply(a)
    expect([...mine.all].map(lumpRow)).toEqual([...theirs.all].map(lumpRow))
    expect(mine.volume()).toBeCloseTo(3.5 * LOAD, 5)
    // What was heard is not told again.
    expect(mine.takeChanges()).toHaveLength(0)
  })

  it('nobody can fill the forest with it', () => {
    const daub = new Daub()
    daub.apply(Array.from({ length: MOST_LUMPS + 50 }, (_, n) => ({ at: vec3(40 + (n % 100) * 0.5, 1 + Math.floor(n / 100) * 0.4, 0), out: OUT, volume: LOAD })))
    expect(daub.count).toBe(MOST_LUMPS)
    expect(daub.put(vec3(30, 1, 5), OUT, LOAD)).toBe(false)
  })
})

describe('a lump as a row of numbers', () => {
  const lump = { at: vec3(60.123, 1.5, -2.25), out: vec3(0, 0.6, 0.8), volume: 0.012 }

  it('is the same afterwards', () => {
    const back = parseLump(lumpRow(lump))!
    expect(length(sub(back.at, lump.at))).toBeLessThan(1e-9)
    expect(back).toEqual(lump)
  })

  it('is not believed if it makes no sense', () => {
    const row = lumpRow(lump)
    const wrong = (at: number, value: unknown): unknown[] => row.map((old, n) => (n === at ? value : old))
    for (const bad of [null, {}, [], row.slice(1), wrong(0, 'x'), wrong(0, 1e9), wrong(1, Infinity), wrong(2, 0.5), wrong(4, 5000), wrong(6, 1e9), [...row, 1]]) expect(parseLump(bad)).toBeNull()
    expect(parseLumps([row, wrong(0, NaN)], 10)).toBeNull()
    expect(parseLumps([row, row, row], 2)).toBeNull()
    expect(parseLumps([row], 2)).toEqual([lump])
  })
})
