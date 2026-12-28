import { describe, expect, it } from 'vitest'
import { FLAT, greysOf, slopesOf, withHeights } from '../src/render/reliefMaps'

const SIZE = 16
const picture = (height: (x: number, y: number) => number): Uint8ClampedArray =>
  Uint8ClampedArray.from({ length: SIZE * SIZE }, (_, i) => 255 * height(i % SIZE, Math.floor(i / SIZE)))
/** How the surface leans at a pixel, -1..1 along u and v. */
const leanAt = (slopes: Uint8Array, x: number, y: number): readonly [number, number] => {
  const i = (y * SIZE + x) * 2
  return [(slopes[i]! - FLAT) / 127, (slopes[i + 1]! - FLAT) / 127]
}
/** One wave from edge to edge. */
const wave = (n: number): number => 0.5 + 0.5 * Math.sin((n / SIZE) * Math.PI * 2)

describe('slopes of a surface, worked out from its heights', () => {
  it('are none where it is level', () => {
    expect([...new Set(slopesOf(picture(() => 0.7), SIZE, 0.05))]).toEqual([FLAT])
  })

  it('lean away from what is higher, along u and along v', () => {
    const [along, across] = [slopesOf(picture((x) => wave(x)), SIZE, 0.05), slopesOf(picture((_, y) => wave(y)), SIZE, 0.05)]
    // The wave rises here, so the surface looks back to where it is lower.
    expect(leanAt(along, 1, 5)[0]).toBeLessThan(-0.05)
    expect(leanAt(along, 1, 5)[1]).toBe(0)
    expect(leanAt(across, 5, 1)[1]).toBeLessThan(-0.05)
    expect(leanAt(across, 5, 1)[0]).toBe(0)
    expect(leanAt(along, 8, 5)[0]).toBeGreaterThan(0.05)
  })

  it('go on across the edge, because the picture repeats', () => {
    const slopes = slopesOf(picture((x, y) => wave(x) * wave(y)), SIZE, 0.05)
    for (let y = 0; y < SIZE; y++) expect(Math.abs(leanAt(slopes, 0, y)[0] - leanAt(slopes, SIZE - 1, y)[0])).toBeLessThan(0.12)
  })

  it('are as steep in a small picture as in a large one of the same surface', () => {
    const large = Uint8ClampedArray.from({ length: 4 * SIZE * SIZE }, (_, i) => 255 * wave((i % (2 * SIZE)) / 2))
    const [small, fine] = [slopesOf(picture((x) => wave(x)), SIZE, 0.05), slopesOf(large, 2 * SIZE, 0.05)]
    expect((fine[0]! - FLAT) / 127).toBeCloseTo(leanAt(small, 0, 0)[0], 1)
  })

  it('never lean further than the graphics card can store', () => {
    const steep = slopesOf(picture((x) => x % 2), SIZE, 9)
    for (const value of steep) expect(value).toBeGreaterThan(0)
  })
})

describe('colours and heights in one picture', () => {
  it('are read from a picture in shades of grey as one number for a pixel', () => {
    expect([...greysOf(Uint8ClampedArray.from([9, 9, 9, 255, 70, 70, 70, 255]))]).toEqual([9, 70])
  })

  it('keep the colours and take the brightness of the heights as the fourth value', () => {
    const colors = Uint8ClampedArray.from([10, 20, 30, 255, 40, 50, 60, 255])
    const heights = Uint8ClampedArray.from([200, 100])
    expect([...withHeights(colors, heights)]).toEqual([10, 20, 30, 200, 40, 50, 60, 100])
    expect(colors[3]).toBe(255)
  })
})
