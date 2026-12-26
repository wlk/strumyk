import { describe, expect, it } from 'vitest'
import { fbmTile, valueTile } from '../src/core/noiseTile'

const mean = (a: Float32Array): number => a.reduce((sum, v) => sum + v, 0) / a.length
const spread = (a: Float32Array): number => Math.sqrt(a.reduce((sum, v) => sum + (v - mean0) ** 2, 0) / a.length)
let mean0 = 0

describe('noise tiles', () => {
  it('value tile: even spread between 0 and 1, the same every time', () => {
    const tile = valueTile(128)
    expect(tile.length).toBe(128 * 128)
    expect(Math.min(...tile)).toBeGreaterThanOrEqual(0)
    expect(Math.max(...tile)).toBeLessThanOrEqual(1)
    expect(mean(tile)).toBeCloseTo(0.5, 1)
    expect(valueTile(128)).toEqual(tile)
  })

  it('layered tile: the levels the shaders were tuned for', () => {
    const tile = fbmTile(256, 16)
    mean0 = mean(tile)
    // Four layers with weights 1/2, 1/4, 1/8, 1/16 of noise with mean 1/2.
    expect(mean0).toBeGreaterThan(0.44)
    expect(mean0).toBeLessThan(0.5)
    expect(spread(tile)).toBeGreaterThan(0.09)
    expect(spread(tile)).toBeLessThan(0.15)
  })

  it('layered tile: smooth, also across the edge where it repeats', () => {
    const size = 256
    const tile = fbmTile(size, 16)
    const steps = (from: number, to: number) => Array.from({ length: size }, (_, i) => Math.abs(tile[from * size + i]! - tile[to * size + i]!))
    const across = Array.from({ length: size }, (_, i) => Math.abs(tile[i * size]! - tile[i * size + size - 1]!))
    const inside = Math.max(...steps(10, 11), ...steps(100, 101))
    expect(Math.max(...steps(0, size - 1), ...across)).toBeLessThan(inside * 1.6)
  })

  it('refuses a tile that cannot repeat', () => {
    expect(() => fbmTile(100, 16)).toThrow(/multiple/)
  })
})
