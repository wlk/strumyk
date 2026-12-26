import { beforeEach, describe, expect, it } from 'vitest'
import { CellStamps, CELLS } from '../src/render/bootMarkCells'

let stamps: CellStamps
const at = (x: number, z: number) => ({ x, z, yaw: 0.4, side: 'left' as const })
beforeEach(() => { stamps = new CellStamps() })

describe('which marks touch a piece of ground', () => {
  it('names the newest mark first, then the one before it', () => {
    stamps.stamp(0, at(5, -3))
    expect(stamps.slotsAt(5, -3)).toEqual([0])
    stamps.stamp(300, at(5.02, -3))
    stamps.stamp(2047, at(5.04, -3))
    expect(stamps.slotsAt(5.02, -3)).toEqual([2047, 300])
    expect(stamps.slotsAt(6, -3)).toEqual([])
  })

  it('tells which cells changed, and none for a mark that is on top already', () => {
    expect(stamps.stamp(7, at(-0.02, -0.03)).length).toBeGreaterThan(4)
    expect(stamps.slotsAt(-0.02, -0.03)).toEqual([7])
    expect(stamps.stamp(7, at(-0.02, -0.03))).toEqual([])
  })

  it('a slot that is used again counts as the newest in its new place', () => {
    stamps.stamp(1, at(10, 2))
    stamps.stamp(2, at(10, 2))
    stamps.stamp(1, at(10, 2))
    expect(stamps.slotsAt(10, 2)).toEqual([1, 2])
  })

  it('repeats along the stream, so that marks far away give way to near ones', () => {
    const length = CELLS.alongX / CELLS.perMetre
    stamps.stamp(4, at(3, 1))
    stamps.stamp(5, at(3 + length, 1))
    expect(stamps.slotsAt(3, 1)).toEqual([5, 4])
    // Back again: the near one is stamped once more.
    stamps.stamp(4, at(3, 1))
    expect(stamps.slotsAt(3, 1)[0]).toBe(4)
  })
})
