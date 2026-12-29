import { describe, expect, it } from 'vitest'
import { rippleTile, wavesOf } from '../src/core/rippleTile'

const SIZE = 256
const tile = rippleTile(SIZE)
const at = (x: number, y: number): readonly number[] => [...tile.subarray((y * SIZE + x) * 4, (y * SIZE + x) * 4 + 4)]

describe('ripples', () => {
  it('are the sum of their waves: slope along both sides, and height', () => {
    for (const [x, y] of [[0, 0], [1, 0], [77, 130], [255, 255], [3, 201]] as const) {
      const sum = wavesOf().reduce(([sx, sz, h], { fx, fz, phase, amplitude }) => {
        const angle = ((fx * x + fz * y) / SIZE) * Math.PI * 2 + phase
        return [sx + Math.cos(angle) * amplitude * fx, sz + Math.cos(angle) * amplitude * fz, h + Math.sin(angle) * amplitude] as const
      }, [0, 0, 0] as readonly [number, number, number])
      const [slopeX, slopeZ, height, full] = at(x, y)
      expect(slopeX).toBeCloseTo(sum[0] * 0.06, 5)
      expect(slopeZ).toBeCloseTo(sum[1] * 0.06, 5)
      expect(height).toBeCloseTo(sum[2] * 0.25 + 0.5, 5)
      expect(full).toBe(1)
    }
  })

  it('go on without a seam where the tile repeats', () => {
    const steps = (from: number, to: number): number => Math.max(...Array.from({ length: SIZE }, (_, i) => Math.max(Math.abs(at(i, from)[2]! - at(i, to)[2]!), Math.abs(at(from, i)[2]! - at(to, i)[2]!))))
    expect(steps(SIZE - 1, 0)).toBeLessThan(Math.max(steps(10, 11), steps(100, 101)) * 1.6)
  })
})
