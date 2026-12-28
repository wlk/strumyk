import { describe, expect, it } from 'vitest'
import { HollowFinder, levelOf, type Field, type Hollow } from '../src/sim/hollows'

const CELL = 0.1
/** A slope that falls toward a stream along its last rows, with whatever `shape` takes away from it or adds. */
const slope = (nx: number, nz: number, shape: (x: number, z: number) => number = () => 0): Field => {
  const bed = new Float32Array(nx * nz)
  for (let i = 0; i < nx; i++) for (let k = 0; k < nz; k++) {
    const [x, z] = [(i + 0.5) * CELL, (k + 0.5) * CELL]
    bed[i * nz + k] = (nz * CELL - z) * 0.05 + shape(x, z)
  }
  return { nx, nz, cell: CELL, bed, isOutlet: (_, k) => k >= nz - 4 }
}
const bowl = (x0: number, z0: number, radius: number, depth: number) => (x: number, z: number): number =>
  -depth * Math.max(0, 1 - ((x - x0) ** 2 + (z - z0) ** 2) / radius ** 2)

const find = (field: Field, from = 0, to = field.nx): readonly Hollow[] => {
  const work = new HollowFinder(field).find(from, to)
  for (;;) {
    const { done, value } = work.next()
    if (done) return value
  }
}
/** Litres in a hollow that is filled up to a level. */
const volumeAt = ({ cells }: Hollow, { bed, cell }: Field, level: number): number => cells.reduce((sum, c) => sum + Math.max(0, level - bed[c]!), 0) * cell * cell

describe('hollows of the ground', () => {
  it('a slope has none, a bowl in it is one, up to the lowest point of its rim', () => {
    expect(find(slope(120, 80))).toEqual([])
    const field = slope(120, 80, bowl(6, 3, 0.8, 0.3))
    const [hollow, ...others] = find(field)
    expect(others).toEqual([])
    // The rim is lowest toward the stream, 0.8 m below the middle of the bowl.
    expect(hollow!.brim).toBeCloseTo((8 - 3.8) * 0.05, 1)
    expect(Math.min(...Array.from(hollow!.cells, (c) => field.bed[c]!))).toBeCloseTo((8 - 3) * 0.05 - 0.3, 1)
    expect(hollow!.area).toBeGreaterThan(1)
    expect(hollow!.area).toBeLessThan(Math.PI * 0.8 ** 2)
    expect(hollow!.room).toBeCloseTo(volumeAt(hollow!, field, hollow!.brim), 6)
    // The lowest cell comes first.
    expect(field.bed[hollow!.cells[0]!]).toBe(Math.min(...Array.from(hollow!.cells, (c) => field.bed[c]!)))
  })

  it('two bowls with a low ridge between them are one when both are full', () => {
    const [a, b] = [bowl(5, 3, 0.7, 0.3), bowl(6.1, 3, 0.7, 0.3)]
    const hollows = find(slope(120, 80, (x, z) => Math.min(a(x, z), b(x, z))))
    expect(hollows).toHaveLength(1)
    expect(hollows[0]!.box.i1 - hollows[0]!.box.i0).toBeGreaterThan(18)
  })

  it('a bowl with a way out to the stream holds nothing', () => {
    const inBowl = bowl(6, 3, 0.8, 0.3)
    // A trench from its middle down to the stream, with a bed that falls all the way.
    const hollows = find(slope(120, 80, (x, z) => (Math.abs(x - 6) < 0.25 && z > 2.9 ? Math.min(-0.31, inBowl(x, z)) : inBowl(x, z))))
    expect(hollows).toEqual([])
  })

  it('water runs over nothing but sides: cells that only touch at a corner do not let it through', () => {
    const field = slope(40, 40, (x, z) => (Math.abs(x - 2) < 0.35 && Math.abs(z - 2) < 0.35 ? -0.2 : 0))
    // One cell of its rim, at the corner, is as low as the floor.
    field.bed[(field.nx / 2 + 3) * field.nz + 23] = 0
    const [hollow] = find(field)
    expect(hollow!.brim).toBeGreaterThan(0.05)
  })

  it('belongs to the part of the ground where it is deepest, and is found whole from there', () => {
    const field = slope(400, 80, bowl(20, 3, 1.5, 0.3))
    const whole = find(field)[0]!
    expect(find(field, 160, 200).length + find(field, 200, 240).length).toBe(1)
    const found = [...find(field, 160, 200), ...find(field, 200, 240)][0]!
    expect(found.cells.length).toBe(whole.cells.length)
    expect(found.brim).toBe(whole.brim)
    expect(find(field, 240, 280)).toEqual([])
  })

  it('a long trench beside the stream is found, however far it goes on beyond the part that is searched', () => {
    // 16 m long, level at the bottom.
    const trench = (x: number, z: number): number => (x > 12 && x < 28 && Math.abs(z - 4) < 0.25 ? -0.25 - (4 - z) * -0.05 : 0)
    const hollows = find(slope(400, 80, trench), 180, 220)
    const all = find(slope(400, 80, trench))
    expect(all).toHaveLength(1)
    expect(all[0]!.cells.length).toBeGreaterThan(600)
    expect(hollows.every(({ cells }) => cells.length === all[0]!.cells.length)).toBe(true)
    const pieces = Array.from({ length: 10 }, (_, n) => find(slope(400, 80, trench), n * 40, (n + 1) * 40)).flat()
    expect(pieces).toHaveLength(1)
  })

  it('knows for every column between which rows it lies', () => {
    const field = slope(120, 80, bowl(6, 3, 0.8, 0.3))
    const { cells, box, spans } = find(field)[0]!
    for (const c of cells) {
      const [i, k] = [Math.floor(c / field.nz), c % field.nz]
      expect(k).toBeGreaterThanOrEqual(spans[(i - box.i0) * 2]!)
      expect(k).toBeLessThanOrEqual(spans[(i - box.i0) * 2 + 1]!)
    }
    expect(spans.length).toBe((box.i1 - box.i0 + 1) * 2)
  })
})

describe('how high water stands in a hollow', () => {
  const field = slope(120, 80, bowl(6, 3, 0.8, 0.3))
  const hollow = find(field)[0]!

  it('the level belongs to the volume, from the first drop to the brim', () => {
    for (const share of [0.01, 0.2, 0.5, 0.9]) {
      const level = levelOf(hollow, field, hollow.room * share)
      expect(volumeAt(hollow, field, level)).toBeCloseTo(hollow.room * share, 6)
    }
  })

  it('no water has no level, and more than fits stands at the brim', () => {
    expect(levelOf(hollow, field, 0)).toBe(-Infinity)
    expect(levelOf(hollow, field, hollow.room * 3)).toBe(hollow.brim)
  })
})
