import { describe, expect, it } from 'vitest'
import { gliding } from '../src/game/flyover/glide'

const row = (count: number, valueAt: (n: number) => number): Float64Array => Float64Array.from({ length: count }, (_, n) => valueAt(n))
const changes = (values: Float64Array): Float64Array => values.slice(1).map((v, n) => v - values[n]!)
const most = (values: Float64Array): number => Math.max(...values.map(Math.abs))

describe('a calm row', () => {
  it('keeps what is calm already: a straight line and a wide bend', () => {
    const line = row(200, (n) => 3 + n * 0.2)
    gliding(line, 60).forEach((v, n) => expect(v).toBeCloseTo(line[n]!, 4))
    const bend = row(600, (n) => 5 * Math.sin((n / 600) * 2 * Math.PI))
    gliding(bend, 60).forEach((v, n) => expect(Math.abs(v - bend[n]!)).toBeLessThan(0.05))
  })

  it('smooths away what goes up and down within a short way', () => {
    const shaky = row(400, (n) => Math.sin((n / 12) * 2 * Math.PI))
    expect(most(gliding(shaky, 60).slice(60, -60))).toBeLessThan(0.01)
  })

  it('has no corner and no sudden bend where the wanted row has a step', () => {
    const calm = gliding(row(300, (n) => (n < 150 ? 0 : 1)), 60)
    expect(most(changes(calm))).toBeLessThan(0.05)
    expect(most(changes(changes(calm)))).toBeLessThan(0.006)
  })

  it('goes around what is in the way, and begins early', () => {
    // A trunk of ten places that has to be passed at 2 or more.
    const [low, high] = [row(300, (n) => (n >= 145 && n < 155 ? 2 : -9)), row(300, () => 9)]
    const calm = gliding(row(300, () => 0), 80, { low, high })
    calm.forEach((v, n) => expect(v).toBeGreaterThan(low[n]! - 0.02))
    expect(calm[125]).toBeGreaterThan(0.7)
    expect(most(changes(calm))).toBeLessThan(0.14)
    expect(Math.abs(calm[10]!)).toBeLessThan(0.1)
  })

  it('finds the way between two trunks on different sides', () => {
    const low = row(300, (n) => (n >= 100 && n < 108 ? 1 : -9))
    const high = row(300, (n) => (n >= 180 && n < 188 ? -1 : 9))
    const calm = gliding(row(300, () => 0), 80, { low, high })
    calm.forEach((v, n) => {
      expect(v).toBeGreaterThan(low[n]! - 0.02)
      expect(v).toBeLessThan(high[n]! + 0.02)
    })
  })

  it('leaves the wanted row alone, and rows too short to bend', () => {
    const wanted = row(50, (n) => n % 2)
    gliding(wanted, 20, { low: row(50, () => 0), high: row(50, () => 1) })
    expect(wanted).toEqual(row(50, (n) => n % 2))
    expect(gliding(row(3, (n) => n % 2), 20)).toEqual(row(3, (n) => n % 2))
  })
})
