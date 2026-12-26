import { describe, expect, it } from 'vitest'
import { rasterizeSolids, type Solid } from '../src/sim/rasterize'

const grid = { minX: 0, minZ: 0, cell: 0.1, nx: 20, nz: 20, bed: new Float32Array(400) }
const collect = (solids: Solid[]) => {
  const cells = new Map<string, { bottom: number; top: number; solidity: number }>()
  rasterizeSolids(solids, grid, (i, k, bottom, top, solidity) => cells.set(`${i},${k}`, { bottom, top, solidity }))
  return cells
}
const level = { x: 0, y: 0, z: 0, w: 1 }

describe('rasterizeSolids', () => {
  it('marks cells under a rock up to its top', () => {
    const cells = collect([{ kind: 'ellipsoid', center: { x: 1.05, y: 0.12, z: 1.05 }, rotation: level, radii: { x: 0.2, y: 0.12, z: 0.2 }, solidity: 1 }])
    const middle = cells.get('10,10')!
    expect(middle.bottom).toBeLessThanOrEqual(0.02)
    expect(middle.top).toBeGreaterThan(0.21)
    expect(middle.solidity).toBeCloseTo(1, 1)
    expect(cells.has('14,10')).toBe(false)
  })

  it('leaves no holes along a thin diagonal stick', () => {
    const cells = collect([{ kind: 'capsules', solidity: 0.9, segments: [{ a: { x: 0.35, y: 0.05, z: 0.35 }, b: { x: 1.65, y: 0.05, z: 1.4 }, radius: 0.012 }] }])
    for (let i = 4; i <= 15; i++) {
      expect([...cells.keys()].some((key) => key.startsWith(`${i},`))).toBe(true)
    }
    // Water cannot slip through diagonally: consecutive columns share or touch a row.
    const rows = (i: number) => [...cells.keys()].filter((key) => key.startsWith(`${i},`)).map((key) => Number(key.split(',')[1]))
    for (let i = 4; i < 15; i++) expect(rows(i).some((k) => rows(i + 1).includes(k))).toBe(true)
  })

  it('keeps the gap under a log that bridges the stream', () => {
    const cells = collect([{ kind: 'capsules', solidity: 1, segments: [{ a: { x: 1, y: 0.5, z: 0.1 }, b: { x: 1, y: 0.5, z: 1.9 }, radius: 0.15 }] }])
    expect(cells.get('10,10')!.bottom).toBeGreaterThan(0.3)
  })

  it('ignores objects outside the grid', () => {
    expect(collect([{ kind: 'ellipsoid', center: { x: -9, y: 0, z: 50 }, rotation: level, radii: { x: 1, y: 1, z: 1 }, solidity: 1 }]).size).toBe(0)
  })
})
