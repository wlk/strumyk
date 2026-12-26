import { describe, expect, it } from 'vitest'
import { paintRelief, type ReliefArea } from '../src/world/relief'
import { centerSlope, centerZ, halfWidth, ISLANDS, SOURCE_X, zAt } from '../src/world/stream'

const area = (patch: Partial<ReliefArea> = {}): ReliefArea => ({ minX: 60, minZ: -8, columns: 24, rows: 32, cell: 0.5, ...patch })
const pixel = (pixels: Uint8ClampedArray, columns: number, column: number, row: number) => {
  const at = (row * columns + column) * 4
  return { r: pixels[at]!, g: pixels[at + 1]!, b: pixels[at + 2]!, a: pixels[at + 3]! }
}
/** Far away from the stream, so that only the slope matters. */
const dry = area({ minZ: 40, columns: 6, rows: 6 })
const brightness = (height: (x: number, z: number) => number) => {
  const pixels = paintRelief(dry, height)
  return pixels.reduce((sum, value, i) => (i % 4 === 3 ? sum : sum + value), 0) / (pixels.length * 0.75)
}

describe('relief for the map', () => {
  it('fills the area with solid colour', () => {
    const pixels = paintRelief(area())
    expect(pixels.length).toBe(24 * 32 * 4)
    expect(pixels.every((value, i) => i % 4 !== 3 || value === 255)).toBe(true)
  })

  it('shows the stream as water and the banks as land', () => {
    const x = 70.25
    const at = (z: number) => pixel(paintRelief({ minX: x - 0.25, minZ: z - 0.25, columns: 1, rows: 1, cell: 0.5 }), 1, 0, 0)
    const [water, land] = [at(centerZ(x)), at(zAt(x, 5))]
    expect(water.b).toBeGreaterThan(water.r)
    expect(land.r).toBeGreaterThan(land.b)
  })

  it('shows islands as land, and no stream above the source', () => {
    const at = (x: number, z: number) => pixel(paintRelief({ minX: x - 0.25, minZ: z - 0.25, columns: 1, rows: 1, cell: 0.5 }), 1, 0, 0)
    for (const { x, distance } of ISLANDS) {
      const island = at(x, zAt(x, distance))
      expect(island.r, `island at ${x}`).toBeGreaterThan(island.b)
    }
    const hill = at(SOURCE_X - 5, centerZ(SOURCE_X - 5))
    expect(hill.r).toBeGreaterThan(hill.b)
  })

  it('has a soft shore instead of steps', () => {
    const x = 132.25
    const shore = centerZ(x) + halfWidth(x) * Math.sqrt(1 + centerSlope(x) ** 2)
    const pixels = paintRelief({ minX: x - 0.25, minZ: shore - 1.25, columns: 1, rows: 5, cell: 0.5 })
    const [water, edge, land] = [0, 2, 4].map((row) => pixel(pixels, 1, 0, row).b) as [number, number, number]
    expect(edge).toBeLessThan(water)
    expect(edge).toBeGreaterThan(land)
  })

  it('is lit from the north-west', () => {
    const facing = brightness((x, z) => 100.5 + (x - 61.5 + z - 41.5) * 0.1)
    const flat = brightness(() => 100.5)
    const averted = brightness((x, z) => 100.5 - (x - 61.5 + z - 41.5) * 0.1)
    expect(facing).toBeGreaterThan(flat)
    expect(flat).toBeGreaterThan(averted)
  })

  it('draws lines of equal height on slopes', () => {
    const wide = area({ minZ: 40, columns: 40, rows: 1 })
    const pixels = paintRelief(wide, (x) => x * 0.5)
    const row = Array.from({ length: 40 }, (_, i) => pixel(pixels, 40, i, 0).r)
    const plain = [...row].sort((a, b) => a - b)[20]!
    const lines = row.filter((value) => Math.abs(value - plain) > 8).length
    expect(lines).toBeGreaterThanOrEqual(4)
    expect(lines).toBeLessThan(24)
  })

  it('gives the same picture wherever a tile begins, so no seams show', () => {
    const [left, right] = [area(), area({ minX: 60 + 10 * 0.5 })]
    const [a, b] = [paintRelief(left), paintRelief(right)]
    for (let row = 0; row < 32; row++) for (let column = 0; column < 14; column++) {
      expect(pixel(a, 24, column + 10, row)).toEqual(pixel(b, 24, column, row))
    }
  })
})
