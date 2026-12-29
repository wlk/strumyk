import { describe, expect, it } from 'vitest'
import { gridStops, LEVELS } from '../src/world/gridLevels'
import { WORLD } from '../src/world/stream'
import { terrainHeight } from '../src/world/terrain'
import { COARSE_STEP, makeStrip, STRIP_STEPS, terrainGrid, type StripPoints } from '../src/world/terrainStrips'
import { speciesIndex } from '../src/world/treeSkeleton'
import { TreeIndex } from '../src/world/woods'

const finish = (work: Generator<void, StripPoints>): { points: StripPoints; pauses: number } => {
  for (let pauses = 0; ; pauses++) {
    const step = work.next()
    if (step.done) return { points: step.value, pauses }
  }
}
const grid = terrainGrid(0.25)
const n = 40
const nobody = new TreeIndex()
const at = ({ position, columns }: StripPoints, row: number, k: number) => [...position.slice((row * columns + k) * 3, (row * columns + k) * 3 + 3)]

describe('strips of the ground', () => {
  it('reach from one end of the world to the other, and as wide as the water and the digging', () => {
    expect(grid.from).toBe(WORLD.farMinX)
    expect(grid.from + grid.strips * grid.length).toBeGreaterThanOrEqual(WORLD.farMaxX)
    expect(grid.across[0]).toBeLessThan(-WORLD.halfZ)
    expect(grid.across.at(-1)).toBeGreaterThan(WORLD.halfZ)
    expect(grid.across.every((z, k) => k === 0 || z > grid.across[k - 1]!)).toBe(true)
    expect(grid.across[grid.even[0]]).toBeCloseTo(-WORLD.halfZ, 9)
    expect(grid.across[grid.even[1]]).toBeCloseTo(WORLD.halfZ, 9)
  })

  it('hang down at both sides: no crack may open beside the tiles of the land, which have other meshes', () => {
    const { points } = finish(makeStrip(grid, nobody, n, false))
    for (const k of [0, points.columns - 1]) {
      const [x, y, z] = at(points, 50, k) as [number, number, number]
      expect(y).toBeLessThan(terrainHeight(x, z) - 0.2)
    }
  })

  it('follow the terrain, and neighbours share their border exactly', () => {
    const [a, b] = [n, n + 1].map((strip) => finish(makeStrip(grid, nobody, strip, false)).points) as [StripPoints, StripPoints]
    expect(a.rows).toBe(STRIP_STEPS + 1)
    for (let k = 1; k < a.columns - 1; k += 7) {
      expect(at(a, a.rows - 1, k)).toEqual(at(b, 0, k))
      const [x, y, z] = at(a, 50, k) as [number, number, number]
      expect(y).toBeCloseTo(terrainHeight(x, z), 3)
    }
    for (let v = 0; v < a.rows * a.columns; v += 31) expect(Math.hypot(...a.normal.slice(v * 3, v * 3 + 3))).toBeCloseTo(1, 5)
  })

  it('know how level the ground is around a point: at a steep bank it changes less from point to point than the normal', () => {
    const { level, normal, rows, columns, even } = finish(makeStrip(terrainGrid(0.1), nobody, 57, false)).points
    let [jumpOfLevel, jumpOfNormal] = [0, 0]
    for (let r = 0; r < rows; r++) for (let k = even[0]; k < even[1]; k++) {
      const v = r * columns + k
      expect(level[v]!).toBeGreaterThan(0)
      expect(level[v]!).toBeLessThanOrEqual(1)
      jumpOfLevel = Math.max(jumpOfLevel, Math.abs(level[v]! - level[v + 1]!))
      jumpOfNormal = Math.max(jumpOfNormal, Math.abs(normal[v * 3 + 1]! - normal[v * 3 + 4]!))
    }
    expect(jumpOfNormal).toBeGreaterThan(0.2)
    expect(jumpOfLevel).toBeLessThan(jumpOfNormal * 0.7)
  })

  it('know the upper edge of a cut and its foot', () => {
    const { cover, position, normal, rows, columns, even } = finish(makeStrip(terrainGrid(0.1), nobody, 57, false)).points
    const level: number[] = []
    let [highest, lowest] = [0, 1]
    for (let r = 0; r < rows; r += 5) for (let k = even[0] + 5; k < even[1] - 5; k++) {
      const v = r * columns + k
      const rise = (a: number, b: number): number => position[(v + a) * 3 + 1]! - position[(v + b) * 3 + 1]!
      const cut = cover[v * 4 + 3]! / 255
      if (normal[v * 3 + 1]! > 0.999 && Math.max(...[-5, 5].map((side) => Math.abs(rise(0, side)))) < 0.02) level.push(cut)
      // Level on one side, and much lower or higher on the other one.
      if (Math.min(rise(0, 5), rise(0, -5)) > -0.05 && Math.max(rise(0, 5), rise(0, -5)) > 0.45) highest = Math.max(highest, cut)
      if (Math.max(rise(0, 5), rise(0, -5)) < 0.05 && Math.min(rise(0, 5), rise(0, -5)) < -0.45) lowest = Math.min(lowest, cut)
    }
    expect(highest).toBeGreaterThan(0.7)
    expect(lowest).toBeLessThan(0.3)
    expect(level.length).toBeGreaterThan(20)
    for (const cut of level) expect(Math.abs(cut - 0.5)).toBeLessThan(0.15)
  })

  it('lie in the leaves of the trees that stand on them', () => {
    const x = grid.from + (n + 0.5) * grid.length
    const alone = (species: string) => new TreeIndex([{ id: 0, species: speciesIndex(species), shape: 0, x, y: 0, z: 9, yaw: 0, scale: 1, leanX: 0, leanZ: 0 }])
    const k = grid.across.findIndex((z) => Math.abs(z - 9) < 0.01)
    const [oak, hornbeam] = ['oak', 'hornbeam'].map((species) => {
      const { mask, columns } = finish(makeStrip(grid, alone(species), n, false)).points
      return mask[((STRIP_STEPS / 2) * columns + k) * 4 + 3]!
    }) as [number, number]
    expect(oak).toBeGreaterThan(190)
    expect(hornbeam).toBeLessThan(90)
  })

  it('coarse ones use the very points that fine ones use at a distance', () => {
    const [fine, coarse] = [false, true].map((far) => finish(makeStrip(grid, nobody, n, far)).points) as [StripPoints, StripPoints]
    const stops = gridStops(fine.columns, fine.even, LEVELS.length)
    expect(coarse.columns).toBe(stops.length)
    expect(coarse.rows).toBe(STRIP_STEPS / COARSE_STEP + 1)
    for (let r = 0; r < coarse.rows; r += 5) stops.forEach((k, s) => expect(at(coarse, r, s)).toEqual(at(fine, r * COARSE_STEP, k)))
  })

  it('are made in many small portions', () => {
    expect(finish(makeStrip(grid, nobody, n, false)).pauses).toBeGreaterThan(200)
  })

  it('are darker at the foot of a tree, also across the border of two strips', () => {
    const x = grid.from + (n + 1) * grid.length
    const trees = new TreeIndex([{ id: 0, species: 0, shape: 0, x, y: 0, z: 9, yaw: 0, scale: 1, leanX: 0, leanZ: 0 }])
    const k = grid.across.findIndex((z) => Math.abs(z - 9) < 0.01)
    const shadeOf = (index: TreeIndex, strip: number, row: number) => {
      const points = finish(makeStrip(grid, index, strip, false)).points
      return points.shade[row * points.columns + k]!
    }
    const dark = shadeOf(trees, n, STRIP_STEPS)
    expect(dark).toBeLessThan(shadeOf(nobody, n, STRIP_STEPS) * 0.5)
    expect(shadeOf(trees, n + 1, 0)).toBe(dark)
  })
})
