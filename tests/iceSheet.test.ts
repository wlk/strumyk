import { beforeEach, describe, expect, it } from 'vitest'
import { IceSheet } from '../src/sim/iceSheet'
import { WaterSim } from '../src/sim/waterSim'

const MIDDLE = { x: 2, z: 2 }
let water: WaterSim
let sheet: IceSheet
const pool = (level = 0.1) => {
  const sim = new WaterSim({ nx: 40, nz: 40, cell: 0.1, minX: 0, minZ: 0, bed: (x) => (x > 3 ? 1 : 0), seepage: 0, closed: true })
  sim.fillTo(level)
  return sim
}
const cover = (dx = 0) => sheet.coverAt(MIDDLE.x + dx, MIDDLE.z)
const kick = () => sheet.strike(MIDDLE.x, MIDDLE.z, 0.45, 1)
const wait = (seconds: number, frost: number) => { for (let t = 0; t < seconds; t += 0.1) sheet.update(frost, 0.1) }

beforeEach(() => {
  water = pool()
  sheet = new IceSheet(water)
  sheet.update(1, 0.1)
})

describe('breaking the ice', () => {
  it('thin ice gives way to one blow, thick ice cracks first', () => {
    sheet.update(0.45, 0.1)
    expect(cover()).toBeGreaterThan(0.5)
    expect(kick()).toMatchObject({ met: expect.closeTo(1, 0), opened: expect.any(Number) })
    expect(cover()).toBeLessThan(0.05)

    sheet = new IceSheet(water)
    sheet.update(1, 0.1)
    kick()
    const once = cover()
    expect(once).toBeGreaterThan(0.2)
    expect(once).toBeLessThan(0.9)
    kick()
    expect(cover()).toBeLessThan(0.05)
  })

  it('only opens the ice around the blow', () => {
    for (let n = 0; n < 5; n++) kick()
    expect(cover(0.2)).toBeLessThan(0.1)
    expect(cover(0.6)).toBeGreaterThan(0.9)
  })

  it('tells how much ice it met and whether water shows', () => {
    const [first, second, third] = [kick(), kick(), kick()]
    expect(first.met).toBeGreaterThan(0.9)
    expect(second.opened).toBeGreaterThan(0)
    // Nothing left to break in the middle, only the rim of the hole.
    expect(third.met).toBeLessThanOrEqual(1)
    for (let n = 0; n < 20; n++) kick()
    expect(kick().opened).toBe(0)
  })

  it('meets nothing on open water, on dry ground and outside the grid', () => {
    expect(sheet.strike(3.6, 2, 0.3, 1)).toEqual({ met: 0, opened: 0 })
    expect(sheet.strike(-20, 2, 0.3, 1)).toEqual({ met: 0, opened: 0 })
    sheet.update(0, 0.1)
    expect(kick()).toEqual({ met: 0, opened: 0 })
    expect(sheet.damage.every((d) => d === 0)).toBe(true)
  })

  it('freezes over again, faster in hard frost', () => {
    const secondsToClose = (frost: number): number => {
      sheet = new IceSheet(water)
      sheet.update(frost, 0.1)
      for (let n = 0; n < 4; n++) kick()
      let seconds = 0
      while (cover() < 0.6 && seconds < 600) { wait(5, frost); seconds += 5 }
      return seconds
    }
    const [hard, light] = [secondsToClose(1), secondsToClose(0.45)]
    expect(hard).toBeGreaterThan(30)
    expect(hard).toBeLessThan(150)
    expect(light).toBeGreaterThan(hard * 1.3)
    expect(light).toBeLessThan(400)
  })

  it('forgets the holes when the ice melts', () => {
    kick()
    kick()
    wait(1, 0)
    sheet.update(1, 0.1)
    expect(cover()).toBeGreaterThan(0.9)
  })

  it('says when the picture has to change', () => {
    const { version } = sheet
    wait(3, 1)
    expect(sheet.version).toBe(version)
    kick()
    expect(sheet.version).toBeGreaterThan(version)
    const broken = sheet.version
    wait(3, 1)
    expect(sheet.version).toBeGreaterThan(broken)
  })
})
