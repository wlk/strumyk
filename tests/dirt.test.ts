import { describe, expect, it } from 'vitest'
import { printed, splashed, trodden, WALKED, washed, type Worn } from '../src/player/dirt'
import type { Side } from '../src/player/skeleton'

const CLEAN: Worn = { soles: { left: 0, right: 0 }, boots: 0, trousers: 0, soaked: 0 }
const MIRE = { mud: 1, wipes: 'soft' } as const
const STREAM = { depth: 0.18, speed: 1.2, flow: 0.3, murk: 0, rain: 0 } as const
const DRY = { depth: 0, speed: 0, flow: 0, murk: 0, rain: 0 } as const

/** Steps with one foot after the other: what sticks to the boots afterwards, and how much mud each of them left behind. */
const walk = (from: Worn, steps: number, under: Parameters<typeof trodden>[2], pace: 'walk' | 'run' = 'walk') => {
  const prints: number[] = []
  let worn = from
  for (let n = 0; n < steps; n++) {
    const side: Side = n % 2 ? 'right' : 'left'
    prints.push(printed(worn, side, under))
    worn = trodden(worn, side, under, pace)
  }
  return { worn, prints }
}
const wait = (from: Worn, seconds: number, weather: Parameters<typeof washed>[1]): Worn => {
  let worn = from
  for (let t = 0; t < seconds; t += 1 / 60) worn = washed(worn, weather, 1 / 60)
  return worn
}

describe('mud on boots and trousers', () => {
  it('sticks to them after a few steps through deep mud, and stays when they walk on', () => {
    const { worn: muddy } = walk(CLEAN, 8, MIRE)
    expect(muddy.boots).toBeGreaterThan(0.75)
    expect(muddy.soles.left).toBeGreaterThan(0.8)
    const { worn: later } = walk(muddy, 40, { mud: 0, wipes: 'soft' })
    expect(later.boots).toBeGreaterThan(muddy.boots * 0.6)
    // The trousers of somebody who walks stay cleaner than those of a runner.
    const { worn: ran } = walk(CLEAN, 8, MIRE, 'run')
    expect(ran.trousers).toBeGreaterThan(muddy.trousers * 2)
  })

  it('damp earth makes them a little dirty, and leaves nearly not at all', () => {
    const [earth, leaves] = [0.35, 0.03].map((mud) => walk(CLEAN, 30, { mud, wipes: 'soft' }).worn.boots) as [number, number]
    expect(earth).toBeGreaterThan(0.2)
    expect(earth).toBeLessThan(0.4)
    expect(leaves).toBeLessThan(0.05)
  })

  it('leaves prints on what is clean, each fainter than the one before, first on snow', () => {
    const { worn: muddy } = walk(CLEAN, 6, MIRE)
    const [wood, snow] = [walk(muddy, 30, { mud: 0, wipes: 'hard' }).prints, walk(muddy, 30, { mud: 0, wipes: 'snow' }).prints]
    for (const prints of [wood, snow]) {
      expect(prints[0]).toBeGreaterThan(0.7)
      prints.slice(2).forEach((print, n) => expect(print).toBeLessThan(prints[n]!))
      expect(prints.at(-1)).toBeLessThan(0.05)
    }
    // More than a few steps, and fewer than anybody would follow through the forest.
    const seen = (prints: readonly number[]): number => prints.filter((print) => print > 0.05).length
    expect(seen(wood)).toBeGreaterThan(12)
    expect(seen(snow)).toBeGreaterThan(8)
    expect(seen(snow)).toBeLessThan(seen(wood))
  })

  it('no mud is seen on mud: boots with less of it than the ground leave none', () => {
    expect(printed(walk(CLEAN, 6, { mud: 0.4, wipes: 'soft' }).worn, 'left', MIRE)).toBe(0)
  })

  it('the stream takes it off within a few steps, and slowly while they stand', () => {
    const { worn: muddy } = walk(CLEAN, 8, MIRE)
    const waded = wait(muddy, 5, STREAM)
    expect(waded.boots).toBeLessThan(0.08)
    expect(waded.soles.left).toBeLessThan(0.08)
    const stood = wait(muddy, 5, { ...STREAM, speed: 0, flow: 0.05 })
    expect(stood.boots).toBeGreaterThan(0.3)
    expect(wait(muddy, 40, { ...STREAM, speed: 0, flow: 0.05 }).boots).toBeLessThan(0.1)
  })

  it('water that covers the soles does not reach the trousers', () => {
    const muddy: Worn = { ...CLEAN, boots: 0.9, trousers: 0.8 }
    expect(wait(muddy, 10, STREAM).trousers).toBeGreaterThan(0.75)
    expect(wait(muddy, 10, { ...STREAM, depth: 0.55 }).trousers).toBeLessThan(0.15)
  })

  it('a puddle full of mud cleans nobody: boots come out of it as brown as the water', () => {
    const puddle = { depth: 0.08, speed: 1, flow: 0, murk: 0.8, rain: 0 }
    expect(wait({ ...CLEAN, boots: 1 }, 20, puddle).boots).toBeGreaterThan(0.25)
    expect(wait(CLEAN, 20, puddle).boots).toBeGreaterThan(0.25)
  })

  it('rain rinses it off in minutes', () => {
    const muddy: Worn = { ...CLEAN, boots: 0.9, trousers: 0.8 }
    const rained = wait(muddy, 60, { ...DRY, rain: 1 })
    expect(rained.boots).toBeGreaterThan(0.5)
    expect(rained.boots).toBeLessThan(0.85)
    expect(wait(muddy, 60, DRY).boots).toBeCloseTo(0.9, 5)
  })

  it('a splash of brown water spots the trousers, and clear water only wets them', () => {
    const [brown, clear] = [splashed(CLEAN, { strength: 0.8, murk: 0.7 }), splashed(CLEAN, { strength: 0.8, murk: 0 })]
    expect(brown.trousers).toBeGreaterThan(0.15)
    expect(clear.trousers).toBe(0)
    for (const { soaked } of [brown, clear]) expect(soaked).toBeGreaterThan(0.2)
  })

  it('cloth is wet up to where the water was, and dries from above within a few minutes', () => {
    const wet = wait(CLEAN, 1, { ...STREAM, depth: 0.6 })
    expect(wet.soaked).toBeCloseTo(0.6, 2)
    const later = wait(wet, 60, DRY)
    expect(later.soaked).toBeGreaterThan(0.2)
    expect(later.soaked).toBeLessThan(0.55)
    expect(wait(wet, 400, DRY).soaked).toBe(0)
    // In the rain nothing dries.
    expect(wait(wet, 60, { ...DRY, rain: 1 }).soaked).toBeCloseTo(0.6, 2)
  })

  it('everybody begins like somebody who has walked here for a while', () => {
    expect(WALKED.boots).toBeGreaterThan(0.2)
    expect(WALKED.boots).toBeLessThan(0.5)
    // But leaves no trail of mud from the first step on.
    expect(printed(WALKED, 'left', { mud: 0, wipes: 'hard' })).toBeLessThan(0.05)
  })
})
