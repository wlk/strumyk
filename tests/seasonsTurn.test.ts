import { describe, expect, it } from 'vitest'
import { SEASONS } from '../src/config/settings'
import { FADE, fadeOf, joinsAfter, SEASON_LASTS, yearFrom } from '../src/ui/seasonsTurn'

/** How opaque the browser draws a picture at one moment of the year, 0..1. Between two keyframes it changes evenly. */
const opacityAt = (n: number, count: number, moment: number): number => {
  if (n === 0) return 1
  const frames = fadeOf(n, count)
  const next = frames.findIndex(({ offset }) => offset >= moment)
  const [a, b] = [frames[Math.max(0, next - 1)]!, frames[next]!]
  return b.offset === a.offset ? b.opacity : a.opacity + (b.opacity - a.opacity) * ((moment - a.offset) / (b.offset - a.offset))
}
/** What each picture adds to what the eye sees. The last one lies on top. */
const seenAt = (count: number, moment: number, missing: readonly number[] = []): readonly number[] => {
  const opacities = Array.from({ length: count }, (_, n) => (missing.includes(n) ? 0 : opacityAt(n, count, moment)))
  return opacities.map((opacity, n) => opacities.slice(n + 1).reduce((share, above) => share * (1 - above), opacity))
}
const MOMENTS = Array.from({ length: 1001 }, (_, i) => i / 1000)
/** More than this between two moments, 12 ms of the year, would be seen as a jump and not as a fade. */
const JUMP = 0.05
const sum = (values: readonly number[]): number => values.reduce((a, b) => a + b, 0)

describe('the seasons behind the loading text', () => {
  it('begin with the season of the walk and go on through the year', () => {
    expect(yearFrom('lateAutumn')).toEqual(['lateAutumn', 'winter', 'spring', 'summer', 'autumn'])
    for (const season of SEASONS) expect([...yearFrom(season)].sort()).toEqual([...SEASONS].sort())
  })

  it.each([1, 2, 3, 5])('never let the ground behind the pictures through, with %i of them', (count) => {
    for (const moment of MOMENTS) expect(sum(seenAt(count, moment))).toBeCloseTo(1, 5)
  })

  it.each([2, 3, 5])('show every season alone in its turn, with %i of them', (count) => {
    for (let n = 0; n < count; n++) {
      const calm = (n + (1 - FADE / SEASON_LASTS) / 2) / count
      expect(seenAt(count, calm)[n]).toBeCloseTo(1, 5)
    }
  })

  it.each([2, 3, 5])('only ever blend one season with the next, without a jump, with %i of them', (count) => {
    MOMENTS.forEach((moment, i) => {
      const seen = seenAt(count, moment)
      const visible = seen.flatMap((share, n) => (share > 1e-6 ? [n] : []))
      expect(visible.length).toBeLessThanOrEqual(2)
      if (visible.length === 2) expect([1, count - 1]).toContain(visible[1]! - visible[0]!)
      const before = seenAt(count, MOMENTS[Math.max(0, i - 1)]!)
      for (const [n, share] of seen.entries()) expect(Math.abs(share - before[n]!)).toBeLessThan(JUMP)
    })
  })

  it.each([[[1]], [[4]], [[2, 3]], [[1, 2, 3, 4]]])('go on without a gap or a jump while pictures %j are missing', (missing) => {
    MOMENTS.forEach((moment, i) => {
      const seen = seenAt(5, moment, missing)
      expect(sum(seen)).toBeCloseTo(1, 5)
      const before = seenAt(5, MOMENTS[Math.max(0, i - 1)]!, missing)
      for (const [n, share] of seen.entries()) expect(Math.abs(share - before[n]!)).toBeLessThan(JUMP)
    })
  })

  it('take in a late picture only while it cannot be seen yet', () => {
    const year = SEASON_LASTS * 5
    for (let n = 1; n < 5; n++) for (const elapsed of [0, 0.5, 3, 7.7, 11.9, year, year + 4, 3 * year + 9]) {
      const delay = joinsAfter(n, 5, elapsed)
      // Waiting for the next year, or in this one before its season begins.
      if (delay < 0) expect(opacityAt(n, 5, -delay / year)).toBe(0)
      // In step with the others, whenever it comes.
      const turns = (elapsed + delay) / year
      expect(turns).toBeCloseTo(Math.round(turns), 6)
    }
    expect(joinsAfter(1, 5, 0.1)).toBeCloseTo(-0.1, 6)
    expect(joinsAfter(1, 5, SEASON_LASTS)).toBeGreaterThan(0)
  })

  it('end as they began, so that the next year follows without a jump', () => {
    for (const count of [2, 3, 5]) for (let n = 1; n < count; n++) {
      const frames = fadeOf(n, count)
      expect(frames[0]!.offset).toBe(0)
      expect(frames.at(-1)!.offset).toBe(1)
      expect(frames.at(-1)!.opacity).toBe(frames[0]!.opacity)
    }
  })
})
