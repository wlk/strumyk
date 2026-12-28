import { describe, expect, it } from 'vitest'
import { subdivision } from '../src/render/head/subdivision'

/** A cube with corners at ±1. */
const CUBE = {
  corners: Float32Array.from([-1, -1, -1, 1, -1, -1, 1, 1, -1, -1, 1, -1, -1, -1, 1, 1, -1, 1, 1, 1, 1, -1, 1, 1]),
  quads: Uint16Array.from([0, 3, 2, 1, 4, 5, 6, 7, 0, 1, 5, 4, 2, 3, 7, 6, 1, 2, 6, 5, 0, 4, 7, 3]),
}
/** A flat piece of so many faces along each side, with corners one apart. `without`: faces that are holes. */
const sheet = (size: number, without: readonly number[] = []) => {
  const row = size + 1
  const corners = Float32Array.from({ length: row * row * 3 }, (_, i) => [Math.floor(i / 3) % row, 0, Math.floor(Math.floor(i / 3) / row)][i % 3]!)
  const quads = Uint16Array.from(Array.from({ length: size * size }, (_, n) => n).filter((n) => !without.includes(n)).flatMap((n) => {
    const a = (n % size) + Math.floor(n / size) * row
    return [a, a + row, a + row + 1, a + 1]
  }))
  return { corners, quads }
}
const places = (values: Float32Array) => Array.from({ length: values.length / 3 }, (_, n) => [values[n * 3]!, values[n * 3 + 1]!, values[n * 3 + 2]!] as const)

describe('a mesh that is made finer', () => {
  it('has four faces for each one, and a new corner on every face and every edge', () => {
    const finer = subdivision(CUBE.quads, 8)
    expect(finer.quads.length / 4).toBe(24)
    expect(finer.corners).toBe(8 + 12 + 6)
    expect(Math.max(...finer.quads)).toBe(finer.corners - 1)
    expect(finer.apply(CUBE.corners, 3)).toHaveLength(26 * 3)
  })

  it('is rounder: a cube turns toward a ball', () => {
    const finer = subdivision(CUBE.quads, 8)
    const all = places(finer.apply(CUBE.corners, 3)).map(([x, y, z]) => Math.hypot(x, y, z))
    // √3 before. The rule of Catmull and Clark moves the middles of the edges to 0.75 · √2, and the corners to 5/9 · √3.
    expect(Math.max(...all) / Math.min(...all)).toBeCloseTo((0.75 * Math.SQRT2) / ((5 / 9) * Math.sqrt(3)), 4)
    expect(Math.max(...all)).toBeLessThan(1.1)
  })

  it('keeps the side of its faces that looks outward', () => {
    const finer = subdivision(CUBE.quads, 8)
    const at = places(finer.apply(CUBE.corners, 3))
    for (let i = 0; i < finer.quads.length; i += 4) {
      const [a, b, c] = [at[finer.quads[i]!]!, at[finer.quads[i + 1]!]!, at[finer.quads[i + 2]!]!]
      const [u, v] = [b.map((value, n) => value - a[n]!), c.map((value, n) => value - a[n]!)] as [number[], number[]]
      const out = (u[1]! * v[2]! - u[2]! * v[1]!) * a[0]! + (u[2]! * v[0]! - u[0]! * v[2]!) * a[1]! + (u[0]! * v[1]! - u[1]! * v[0]!) * a[2]!
      expect(out).toBeGreaterThan(0)
    }
  })

  it('leaves a flat sheet flat, with its edges where they were', () => {
    const { corners, quads } = sheet(4)
    const all = places(subdivision(quads, 25).apply(corners, 3))
    for (const [x, y, z] of all) { expect(y).toBe(0); expect(Math.min(x, z)).toBeGreaterThanOrEqual(0); expect(Math.max(x, z)).toBeLessThanOrEqual(4) }
    expect(all.filter(([x]) => x === 0).length).toBeGreaterThan(6)
  })

  it('does not throw a corner away where two holes meet', () => {
    // Two faces are missing that touch at one corner: four cut edges meet there.
    const { corners, quads } = sheet(4, [5, 10])
    for (const [x, , z] of places(subdivision(quads, 25).apply(corners, 3))) { expect(Math.max(x, z)).toBeLessThanOrEqual(4); expect(Math.min(x, z)).toBeGreaterThanOrEqual(0) }
  })

  it('does the same with any number that belongs to a corner', () => {
    const finer = subdivision(CUBE.quads, 8)
    const heights = Float32Array.from({ length: 8 }, (_, n) => CUBE.corners[n * 3 + 1]!)
    const [all, alone] = [finer.apply(CUBE.corners, 3), finer.apply(heights, 1)]
    alone.forEach((height, n) => expect(height).toBeCloseTo(all[n * 3 + 1]!, 6))
  })

  it('refuses more corners than the graphics card can count', () => {
    expect(() => subdivision(new Uint16Array([0, 1, 2, 3]), 65_530)).not.toThrow()
    expect(() => subdivision(new Uint16Array([0, 1, 2, 3]), 65_531)).toThrow('65535')
  })
})
