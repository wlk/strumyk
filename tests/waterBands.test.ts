import { describe, expect, it } from 'vitest'
import { Bands } from '../src/render/waterBands'

const rowsOf = (bands: Bands, n: number): readonly (readonly number[])[] => Array.from({ length: bands.count(n) }, (_, m) => [bands.from(n, m), bands.to(n, m)])

describe('pieces of water in the columns of the map', () => {
  it('a column has none at first, and an empty piece adds none', () => {
    const bands = new Bands(3)
    expect(rowsOf(bands, 1)).toEqual([])
    bands.add(1, 60, -1)
    expect(rowsOf(bands, 1)).toEqual([])
  })

  it('pieces stay apart and in order, whichever comes first', () => {
    const bands = new Bands(3)
    bands.add(1, 100, 120)
    bands.add(1, 20, 30)
    bands.add(1, 60, 70)
    bands.add(2, 5, 6)
    expect(rowsOf(bands, 1)).toEqual([[20, 30], [60, 70], [100, 120]])
    expect(rowsOf(bands, 2)).toEqual([[5, 6]])
    bands.clear()
    expect(rowsOf(bands, 1)).toEqual([])
  })

  it('pieces that overlap or nearly touch are one, or the water between them would be drawn twice', () => {
    const bands = new Bands(1)
    bands.add(0, 20, 30)
    bands.add(0, 60, 70)
    bands.add(0, 33, 40)
    expect(rowsOf(bands, 0)).toEqual([[20, 40], [60, 70]])
    bands.add(0, 25, 65)
    expect(rowsOf(bands, 0)).toEqual([[20, 70]])
    bands.add(0, 10, 90)
    expect(rowsOf(bands, 0)).toEqual([[10, 90]])
    bands.add(0, 40, 50)
    expect(rowsOf(bands, 0)).toEqual([[10, 90]])
  })

  it('has room for only a few in one column: more of them share a piece, and none is forgotten', () => {
    const bands = new Bands(2)
    for (let n = 0; n < 20; n++) bands.add(0, n * 12, n * 12 + 3)
    const rows = rowsOf(bands, 0)
    for (let n = 0; n < 20; n++) expect(rows.some(([from, to]) => from! <= n * 12 && to! >= n * 12 + 3), String(n)).toBe(true)
    for (let m = 1; m < rows.length; m++) expect(rows[m]![0]!).toBeGreaterThan(rows[m - 1]![1]!)
    expect(rowsOf(bands, 1)).toEqual([])
  })

  it('go along when the map moves on, and nothing is known about the new columns', () => {
    const start = (): Bands => { const bands = new Bands(4); for (let n = 0; n < 4; n++) bands.add(n, n * 10, n * 10 + 5); bands.add(2, 50, 60); return bands }
    const firsts = (by: number): readonly (readonly (readonly number[])[])[] => { const bands = start(); bands.shift(by); return Array.from({ length: 4 }, (_, n) => rowsOf(bands, n)) }
    const [a, b, c, d] = firsts(0)
    expect(c).toEqual([[20, 25], [50, 60]])
    expect(firsts(1)).toEqual([b, c, d, []])
    expect(firsts(-1)).toEqual([[], a, b, c])
    for (const by of [4, -4, 90, -90]) expect(firsts(by)).toEqual([[], [], [], []])
  })

  it('takes over the pieces of another column, wider if asked', () => {
    const [a, b] = [new Bands(2), new Bands(1)]
    a.add(0, 20, 30)
    a.add(1, 28, 45)
    b.addAll(0, a, 0, 2)
    b.addAll(0, a, 1, 2)
    expect(rowsOf(b, 0)).toEqual([[18, 47]])
  })
})
