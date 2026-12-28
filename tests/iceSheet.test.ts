import { beforeEach, describe, expect, it } from 'vitest'
import { KICK } from '../src/player/kick'
import { CARRIES, IceSheet, iceVariety, PATCHES, THROUGH, WEIGHT } from '../src/sim/iceSheet'
import { WaterSim } from '../src/sim/waterSim'

const MIDDLE = { x: 2, z: 2 }
/** Frost of a clear winter day, and of one with snowfall. */
const [LIGHT, HARD] = [0.45, 1]
let water: WaterSim
let sheet: IceSheet
const pool = (level = 0.1) => {
  const sim = new WaterSim({ nx: 40, nz: 40, cell: 0.1, minX: 0, minZ: 0, bed: (x) => (x > 3 ? 1 : 0), seepage: 0, closed: true })
  sim.fillTo(level)
  return sim
}
/** Ice that is the same everywhere, `variety` times as strong as the frost alone makes it. */
const freeze = (frost: number, variety = 1): void => {
  sheet = new IceSheet(water, () => variety)
  sheet.update(frost, 0.1)
}
const cover = (dx = 0) => sheet.coverAt(MIDDLE.x + dx, MIDDLE.z)
const kick = () => sheet.strike(MIDDLE.x, MIDDLE.z, KICK.radius, KICK.force)
const tread = (weight: number = WEIGHT.step) => sheet.strike(MIDDLE.x, MIDDLE.z, 0.3, weight, 'weight')
const wait = (seconds: number, frost: number) => { for (let t = 0; t < seconds; t += 0.1) sheet.update(frost, 0.1) }
/** How often something has to come down on the same place until the ice no longer carries there. More than `most` counts as never. */
const untilOpen = (blow: () => unknown, most = 40): number => {
  for (let n = 1; n <= most; n++) {
    blow()
    if (cover() < CARRIES.still) return n
  }
  return Infinity
}

beforeEach(() => {
  water = pool()
  freeze(HARD)
})

describe('breaking the ice', () => {
  it('thin ice gives way to one kick, thick ice cracks first and takes several', () => {
    freeze(LIGHT)
    expect(cover()).toBeGreaterThan(0.5)
    expect(kick()).toMatchObject({ met: expect.closeTo(1, 0), opened: expect.any(Number) })
    expect(cover()).toBeLessThan(0.05)

    freeze(HARD)
    const first = kick()
    expect(first.harm).toBeGreaterThan(0.2)
    expect(first.opened).toBe(0)
    // Cracked, but all of it still there.
    expect(sheet.damage[water.indexAt(MIDDLE.x, MIDDLE.z)]).toBeGreaterThan(0.2)
    expect(cover()).toBeGreaterThan(0.9)
    expect(untilOpen(kick)).toBeLessThanOrEqual(2)
    expect(cover()).toBeLessThan(0.3)
  })

  it('is more durable where it is thicker: the thickest takes four kicks, and never more than five', () => {
    const kicks = [PATCHES.least, 1, PATCHES.most].map((variety) => { freeze(HARD, variety); return untilOpen(kick) })
    expect(kicks[0]).toBeLessThan(kicks[2]!)
    expect(kicks).toEqual(kicks.toSorted((a, b) => a - b))
    expect(kicks[2]).toBeGreaterThanOrEqual(4)
    expect(kicks[2]).toBeLessThanOrEqual(5)
  })

  it('only opens the ice around the blow', () => {
    for (let n = 0; n < 8; n++) kick()
    expect(cover(0.2)).toBeLessThan(0.1)
    expect(cover(0.6)).toBeGreaterThan(0.9)
  })

  it('tells how much ice it met, how much worse it got and whether water shows', () => {
    const [first, second, third] = [kick(), kick(), kick()]
    expect(first.met).toBeGreaterThan(0.9)
    expect(first.harm).toBeGreaterThan(0)
    expect(second.opened + third.opened).toBeGreaterThan(0)
    for (let n = 0; n < 20; n++) kick()
    // Nothing left to break in the middle, only the rim of the hole.
    expect(kick().opened).toBe(0)
  })

  it('meets nothing on open water, on dry ground and outside the grid', () => {
    const missed = { met: 0, opened: 0, harm: 0 }
    expect(sheet.strike(3.6, 2, 0.3, 1)).toEqual(missed)
    expect(sheet.strike(-20, 2, 0.3, 1)).toEqual(missed)
    sheet.update(0, 0.1)
    expect(kick()).toEqual(missed)
    expect(sheet.damage.every((d) => d === 0)).toBe(true)
  })

  it('freezes over again, faster in hard frost', () => {
    const secondsToClose = (frost: number): number => {
      freeze(frost)
      for (let n = 0; n < 6; n++) kick()
      let seconds = 0
      while (cover() < 0.6 && seconds < 600) { wait(5, frost); seconds += 5 }
      return seconds
    }
    const [hard, light] = [secondsToClose(HARD), secondsToClose(LIGHT)]
    expect(hard).toBeGreaterThan(30)
    expect(hard).toBeLessThan(150)
    expect(light).toBeGreaterThan(hard * 1.3)
    expect(light).toBeLessThan(400)
  })

  it('forgets the holes when the ice melts', () => {
    for (let n = 0; n < 6; n++) kick()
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

  it('gives way to whatever is enough for any ice', () => {
    freeze(HARD, PATCHES.most)
    sheet.strike(MIDDLE.x, MIDDLE.z, 0.3, THROUGH)
    expect(cover()).toBe(0)
  })
})

describe('walking on the ice', () => {
  it('thick ice carries a walker for as long as they like: it has to be broken on purpose', () => {
    for (const variety of [1, PATCHES.most]) {
      freeze(HARD, variety)
      expect(untilOpen(tread, 300)).toBe(Infinity)
      expect(tread()).toMatchObject({ met: expect.closeTo(1, 1), harm: 0, opened: 0 })
      expect(sheet.damage.every((d) => d === 0)).toBe(true)
      expect(sheet.version).toBe(0)
      expect(untilOpen(kick)).toBeLessThanOrEqual(5)
    }
  })

  it('gives way under a weight all at once where it is much too thin for it, and under a blow bit by bit', () => {
    // Ice that takes a third of a kick more than the boot weighs on it, and ice that takes a third of that.
    const harm = (variety: number, load: 'blow' | 'weight'): number => { freeze(0.7, variety); return sheet.strike(MIDDLE.x, MIDDLE.z, 0.3, WEIGHT.step, load).harm }
    expect(harm(0.75, 'weight')).toBeGreaterThan(0)
    expect(harm(0.75, 'weight')).toBeCloseTo(harm(0.75, 'blow'), 1)
    expect(harm(0.25, 'weight')).toBeGreaterThan(harm(0.25, 'blow') * 2)
    expect(harm(0.25, 'weight')).toBeGreaterThan(0.75)
  })

  it('thin ice cracks under every step and gives way after a few', () => {
    freeze(LIGHT)
    const first = tread()
    expect(first.harm).toBeGreaterThan(0.1)
    expect(first.opened).toBe(0)
    expect(cover()).toBeGreaterThan(CARRIES.onto)
    const steps = 1 + untilOpen(tread)
    expect(steps).toBeGreaterThanOrEqual(2)
    expect(steps).toBeLessThanOrEqual(5)
  })

  it('the thinnest ice does not carry at all', () => {
    // The first frost only closes the shallow edges.
    water = pool(0.03)
    freeze(0.2, PATCHES.least)
    expect(cover()).toBeGreaterThan(CARRIES.onto)
    expect(untilOpen(tread)).toBe(1)
  })

  it('a jump breaks what a step does not, but not the thickest ice', () => {
    freeze(HARD, 0.7)
    expect(untilOpen(tread, 100)).toBe(Infinity)
    const jumps = untilOpen(() => tread(WEIGHT.landing))
    expect(jumps).toBeGreaterThan(1)
    expect(jumps).toBeLessThan(8)
    freeze(HARD, PATCHES.most)
    expect(untilOpen(() => tread(WEIGHT.landing), 100)).toBe(Infinity)
  })

  it('ice that a kick has cracked carries less than it did', () => {
    freeze(0.7)
    expect(untilOpen(tread, 100)).toBe(Infinity)
    freeze(0.7)
    kick()
    expect(cover()).toBeGreaterThan(CARRIES.onto)
    expect(untilOpen(tread, 100)).toBeLessThan(20)
  })

  it('is thinner toward open water', () => {
    // Deep in the middle of this pool: there the frost has only just closed it.
    water = pool(0.62)
    freeze(0.8)
    const thin = sheet.strengthAt(MIDDLE.x, MIDDLE.z)
    expect(cover()).toBeGreaterThan(0.2)
    expect(cover()).toBeLessThan(0.9)
    water = pool(0.1)
    freeze(0.8)
    expect(cover()).toBeGreaterThan(0.95)
    expect(sheet.strengthAt(MIDDLE.x, MIDDLE.z)).toBeGreaterThan(thin * 1.15)
    expect(sheet.strengthAt(3.6, 2)).toBe(0)
  })
})

describe('the ice of the stream', () => {
  it('is not the same everywhere: thin and thick patches lie side by side, each some steps wide', () => {
    const along = Array.from({ length: 400 }, (_, n) => iceVariety(40 + n * 0.25, 3))
    expect(Math.min(...along)).toBeLessThan(PATCHES.least + 0.25)
    expect(Math.max(...along)).toBeGreaterThan(PATCHES.most - 0.25)
    for (const variety of along) {
      expect(variety).toBeGreaterThanOrEqual(PATCHES.least)
      expect(variety).toBeLessThanOrEqual(PATCHES.most)
    }
    // A boot further on it is not all different: never by half of what lies between the thinnest and the thickest.
    const steps = along.slice(1).map((variety, n) => Math.abs(variety - along[n]!))
    expect(Math.max(...steps)).toBeLessThan((PATCHES.most - PATCHES.least) / 2)
    // The same for everybody, on every load.
    expect(iceVariety(61.3, 2.2)).toBe(iceVariety(61.3, 2.2))
  })

  it('in the snow of winter a walker gets across nearly everywhere, in a clear frost hardly anywhere', () => {
    const carried = (frost: number): number => {
      const places = Array.from({ length: 200 }, (_, n) => iceVariety(40 + n * 0.7, 3 + (n % 5) * 0.4))
      return places.filter((variety) => { freeze(frost, variety); return untilOpen(tread, 60) === Infinity }).length / places.length
    }
    expect(carried(HARD)).toBeGreaterThan(0.9)
    expect(carried(LIGHT)).toBeLessThan(0.1)
    // Snow in late autumn: some of it holds, some does not.
    const mixed = carried(0.58)
    expect(mixed).toBeGreaterThan(0.15)
    expect(mixed).toBeLessThan(0.75)
  })
})
