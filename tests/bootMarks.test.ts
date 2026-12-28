import { beforeEach, describe, expect, it } from 'vitest'
import { targetEnvironment } from '../src/config/environment'
import { DEFAULT_SETTINGS, updateSettings } from '../src/config/settings'
import { BOOT, BootMarks, imprint, MARKS_KEPT, stain, type Imprint, type Underfoot } from '../src/sim/bootMarks'
import { CELLS, cellIndex, cellsOf } from '../src/render/bootMarkCells'

const env = (patch: object) => targetEnvironment(updateSettings(DEFAULT_SETTINGS, patch))
const under = (patch: Partial<Underfoot>): Underfoot => ({ bare: 0, steepness: 0, depth: 0, snowCover: 0, wetness: 0.5, mud: 0, ...patch })
const DRY = () => 0

describe('what a boot leaves behind', () => {
  it('only presses leaves flat, wet ones more than dry ones', () => {
    const [dry, wet] = [imprint(under({ wetness: 0 }))!, imprint(under({ wetness: 1 }))!]
    expect(dry).toMatchObject({ snow: 0, earth: 0 })
    expect(wet.leaves).toBeGreaterThan(dry.leaves * 1.5)
    expect(wet.leaves).toBeLessThan(1)
  })

  it('nothing on a wall of earth: nobody stands there', () => {
    for (const snowCover of [0, 0.9]) expect(imprint(under({ bare: 1, snowCover, steepness: 2.5 }))).toBeNull()
    expect(imprint(under({ bare: 1, steepness: 0.5 }))).not.toBeNull()
  })

  it('a print in sand and bare earth, deeper where it is wet', () => {
    const [dry, wet] = [imprint(under({ bare: 1, wetness: 0 }))!, imprint(under({ bare: 1, wetness: 1 }))!]
    expect(dry.earth).toBeGreaterThan(0.2)
    expect(wet.earth).toBeGreaterThan(dry.earth * 1.5)
    expect(wet.snow).toBe(0)
  })

  it('both where leaves and earth meet: the picture decides which of them shows', () => {
    const { earth, leaves } = imprint(under({ bare: 0.45, wetness: 1 }))!
    expect(earth).toBeGreaterThan(0.8)
    expect(leaves).toBeGreaterThan(0.8)
  })

  it('a print in snow whatever lies below, and none in the frozen earth under it', () => {
    for (const bare of [0, 1]) {
      const { snow, earth } = imprint(under({ bare, snowCover: 0.85 }))!
      expect(snow).toBeGreaterThan(0.9)
      expect(earth).toBeLessThan(0.05)
    }
  })

  it('the mud that it brings along, wherever it stands on something', () => {
    for (const patch of [{ bare: 1 }, { snowCover: 0.9 }, { bare: 0, wetness: 0 }]) expect(imprint(under({ ...patch, mud: 0.6 }))!.mud).toBe(0.6)
    expect(stain(0.6)).toEqual({ snow: 0, earth: 0, leaves: 0, mud: 0.6 })
    expect(stain(0.02)).toBeNull()
  })

  it('nothing in the stream', () => {
    expect(imprint(under({ bare: 1, depth: 0.05 }))).toBeNull()
    expect(imprint(under({ snowCover: 0.9, depth: 0.05 }))).toBeNull()
  })
})

describe('the trail', () => {
  let marks: BootMarks
  const at = (x: number, on: number | null = null) => ({ x, z: 0, yaw: 0.3, side: 'left' as const, on })
  const print = (patch: Partial<Imprint>): Imprint => ({ snow: 0, earth: 0, leaves: 0, mud: 0, ...patch })
  const wait = (seconds: number, patch: object, depthAt: (x: number, z: number, on: number | null) => number = DRY) => {
    for (let t = 0; t < seconds; t += 0.25) marks.update(env(patch), depthAt, 0.25)
  }
  const alive = () => marks.slots.filter((m) => m !== null)
  beforeEach(() => { marks = new BootMarks() })

  it('stays in dry frost and fills up in snowfall', () => {
    marks.add(at(1), print({ snow: 1 }))
    wait(300, { season: 'winter', weather: 'clear' })
    expect(alive()[0]!.snow).toBe(1)
    wait(20, { season: 'winter', weather: 'snow', intensity: 1 })
    expect(alive()[0]!.snow).toBeLessThan(0.95)
    expect(alive()[0]!.snow).toBeGreaterThan(0.5)
    wait(300, { season: 'winter', weather: 'snow', intensity: 1 })
    expect(alive()).toHaveLength(0)
  })

  it('goes with the snow it was made in', () => {
    marks.add(at(1), print({ snow: 1 }))
    wait(2, { season: 'spring', weather: 'clear' })
    expect(alive()).toHaveLength(0)
  })

  it('in earth: stays in dry weather, is washed out by rain and by the stream', () => {
    marks.add(at(1), print({ earth: 1 }))
    marks.add(at(9), print({ earth: 1 }))
    wait(300, { season: 'summer', weather: 'clear' })
    expect(alive()).toHaveLength(2)
    wait(5, { season: 'summer', weather: 'clear' }, (x) => (x > 5 ? 0.1 : 0))
    expect(alive().map((m) => m.x)).toEqual([1])
    wait(400, { season: 'summer', weather: 'rain', intensity: 1 })
    expect(alive()).toHaveLength(0)
  })

  it('leaves spring back within a minute, also in dry weather', () => {
    marks.add(at(1), print({ leaves: 0.6 }))
    wait(8, { season: 'autumn', weather: 'overcast' })
    expect(alive()[0]!.leaves).toBeGreaterThan(0.3)
    wait(60, { season: 'autumn', weather: 'overcast' })
    expect(alive()).toHaveLength(0)
  })

  it('is gone where somebody digs, but not from the trunk above', () => {
    for (const x of [1, 1.2, 3]) marks.add(at(x), print({ earth: 1 }))
    marks.add(at(1.1, 0.6), print({ mud: 1 }))
    marks.erase(1.1, 0, 0.3)
    expect(alive().map((m) => m.x)).toEqual([3, 1.1])
  })

  it('of mud on a stone is washed off by the rain, and by the stream only where it runs over the stone', () => {
    const level = (_x: number, _z: number, on: number | null) => Math.max(0, 0.4 - (on ?? 0))
    marks.add(at(1, 0.6), print({ mud: 1 }))
    marks.add(at(2, 0.3), print({ mud: 1 }))
    wait(6, { season: 'summer', weather: 'clear' }, level)
    expect(alive().map((m) => m.x)).toEqual([1])
    wait(120, { season: 'summer', weather: 'clear' }, level)
    expect(alive()[0]!.mud).toBe(1)
    wait(60, { season: 'summer', weather: 'rain', intensity: 1 }, level)
    expect(alive()[0]!.mud).toBeLessThan(0.8)
    wait(300, { season: 'summer', weather: 'rain', intensity: 1 }, level)
    expect(alive()).toHaveLength(0)
  })

  it('keeps the newest marks and says when something changed', () => {
    const { version } = marks
    for (let n = 0; n < MARKS_KEPT + 5; n++) marks.add(at(n), print({ snow: 1 }))
    expect(marks.version).toBeGreaterThan(version)
    expect(marks.total).toBe(MARKS_KEPT + 5)
    expect(alive()).toHaveLength(MARKS_KEPT)
    expect(Math.min(...alive().map((m) => m.x))).toBe(5)
    const filled = marks.version
    wait(3, { season: 'winter', weather: 'clear' })
    expect(marks.version).toBe(filled)
  })
})

describe('the map that tells the ground shader which marks are near', () => {
  it('covers the whole boot, wherever it points', () => {
    for (let n = 0; n < 40; n++) {
      const mark = { x: -37.3 + n * 2.77, z: 13 - n * 0.63, yaw: n * 0.7, side: n % 2 ? 'left' as const : 'right' as const }
      const cells = new Set(cellsOf(mark).map(([i, k]) => `${i} ${k}`))
      for (let u = -1; u <= 1; u += 0.1) for (let v = -1; v <= 1; v += 0.1) {
        const [along, across] = [u * (BOOT.length / 2 + BOOT.rim), v * (BOOT.width / 2 + BOOT.rim)]
        const x = mark.x - Math.sin(mark.yaw) * along + Math.cos(mark.yaw) * across
        const z = mark.z - Math.cos(mark.yaw) * along - Math.sin(mark.yaw) * across
        expect(cells.has(`${Math.floor(x * CELLS.perMetre)} ${Math.floor(z * CELLS.perMetre)}`)).toBe(true)
      }
      expect(cells.size).toBeLessThan(60)
    }
  })

  it('repeats further away than anybody can see a mark', () => {
    expect(cellIndex(3, 5)).toBe(cellIndex(3 + CELLS.alongX, 5 - CELLS.alongZ))
    expect(cellIndex(-1, -1)).toBe(CELLS.alongX * CELLS.alongZ - 1)
    expect(CELLS.alongX / CELLS.perMetre).toBeGreaterThanOrEqual(64)
    expect(CELLS.alongZ / CELLS.perMetre).toBeGreaterThanOrEqual(32)
  })
})
