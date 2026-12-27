import { describe, expect, it } from 'vitest'
import { targetEnvironment } from '../src/config/environment'
import { DEFAULT_SETTINGS, updateSettings } from '../src/config/settings'
import { createRandom } from '../src/core/random'
import { dryingRate, MARKS_KEPT, splatter, stainOf, WetMarks } from '../src/sim/wetMarks'

const env = (patch: object = {}) => targetEnvironment(updateSettings(DEFAULT_SETTINGS, patch))
const MIST = env()
const SUMMER = env({ season: 'summer', weather: 'clear', wind: 0.6 })
/** A drop from the crown of a splash, and a gob of water as big as a cherry. */
const [DROP, GOB] = [0.0025, 0.012]

const wait = (marks: WetMarks, seconds: number, weather = MIST): void => {
  for (let t = 0; t < seconds; t += 0.5) marks.update(weather, 0.5)
}
/** Seconds until nothing is left. */
const lifetime = (dropRadius: number, weather = MIST): number => {
  const marks = new WetMarks()
  marks.add({ x: 0, z: 0, ...stainOf(dropRadius) })
  for (let seconds = 0; seconds < 3600; seconds += 0.5) {
    if (marks.filmAt(0, 0) === 0) return seconds
    marks.update(weather, 0.5)
  }
  return Infinity
}

describe('what a drop leaves on dry ground', () => {
  it('a round stain several times as wide as the drop, and a film of water thinner than a millimetre', () => {
    const [small, big] = [stainOf(DROP), stainOf(GOB)]
    expect(small.radius).toBeGreaterThan(DROP * 3)
    expect(small.radius).toBeLessThan(DROP * 8)
    expect(big.radius).toBeGreaterThan(small.radius * 3)
    expect(small.film).toBeGreaterThan(0.05)
    expect(big.film).toBeGreaterThan(small.film)
    expect(big.film).toBeLessThanOrEqual(1)
  })

  it('a lump of water runs apart until it is thin, and none of it is lost', () => {
    const millilitres = (dropRadius: number): number => (4 / 3) * Math.PI * (dropRadius * 100) ** 3
    // A dome holds half of what a slab of the same thickness would: metres and millimetres make litres.
    const held = ({ radius, film }: { radius: number; film: number }): number => (Math.PI * radius * radius * film) / 2 * 1000
    for (const dropRadius of [DROP, GOB, 0.025]) expect(held(stainOf(dropRadius))).toBeCloseTo(millilitres(dropRadius), 6)
    expect(stainOf(0.025).film).toBe(stainOf(GOB).film)
    expect(stainOf(0.025).radius).toBeGreaterThan(0.2)
  })

  it('the film is thickest in the middle and ends at the rim', () => {
    const marks = new WetMarks()
    const stain = stainOf(GOB)
    marks.add({ x: 3, z: -2, ...stain })
    expect(marks.all).toHaveLength(1)
    expect(marks.filmAt(3, -2)).toBeCloseTo(stain.film, 6)
    expect(marks.filmAt(3 + stain.radius * 0.5, -2)).toBeLessThan(stain.film)
    expect(marks.filmAt(3 + stain.radius * 0.5, -2)).toBeGreaterThan(stain.film / 2)
    expect(marks.filmAt(3, -2 + stain.radius * 1.01)).toBe(0)
    expect(marks.filmAt(40, 0)).toBe(0)
  })

  it('where two stains lie on each other the thicker film counts', () => {
    const marks = new WetMarks()
    marks.add({ x: 0, z: 0, ...stainOf(GOB) })
    marks.add({ x: 0.01, z: 0, ...stainOf(DROP) })
    expect(marks.filmAt(0, 0)).toBeCloseTo(stainOf(GOB).film, 6)
  })
})

describe('how a drop bursts', () => {
  const random = createRandom(5)
  /** What a hundred drops leave that fly toward +x and land at the origin. */
  const bursts = (dropRadius: number) => Array.from({ length: 100 }, () => splatter(0, 0, dropRadius, 0, random))

  it('the stain lies where the drop came down', () => {
    for (const [stain] of bursts(GOB)) expect(stain).toEqual({ x: 0, z: 0, ...stainOf(GOB) })
  })

  it('a gob throws more specks than a fine drop, which often throws none', () => {
    const specks = (dropRadius: number): number => bursts(dropRadius).reduce((sum, stains) => sum + stains.length - 1, 0)
    const [fine, gobs] = [specks(0.0014), specks(GOB)]
    expect(fine).toBeLessThan(100)
    expect(gobs).toBeGreaterThan(fine * 3)
    expect(gobs).toBeLessThanOrEqual(700)
  })

  it('the specks are smaller than the stain, and lie ahead of it, clear of its middle', () => {
    const stain = stainOf(GOB)
    for (const [, ...specks] of bursts(GOB)) {
      for (const speck of specks) {
        expect(speck.radius).toBeLessThan(stain.radius * 0.6)
        expect(speck.x).toBeGreaterThan(stain.radius * 0.8)
        expect(Math.hypot(speck.x, speck.z)).toBeLessThan(stain.radius * 3.01)
        expect(Math.abs(speck.z)).toBeLessThan(speck.x)
      }
    }
  })
})

describe('drying', () => {
  it('a stain shrinks from the rim and is gone after a while: a drop within a few minutes, a gob within some more', () => {
    const marks = new WetMarks()
    const stain = stainOf(GOB)
    marks.add({ x: 0, z: 0, ...stain })
    const wetAt = (share: number) => marks.filmAt(stain.radius * share, 0) > 0
    expect(wetAt(0.9)).toBe(true)
    wait(marks, lifetime(GOB) / 2)
    expect(wetAt(0.9)).toBe(false)
    expect(wetAt(0.3)).toBe(true)
    expect(marks.filmAt(0, 0)).toBeLessThan(stain.film * 0.6)
    wait(marks, lifetime(GOB) / 2 + 2)
    expect(marks.filmAt(0, 0)).toBe(0)
    expect(marks.all).toHaveLength(0)

    expect(lifetime(DROP)).toBeGreaterThan(40)
    expect(lifetime(DROP)).toBeLessThan(180)
    expect(lifetime(GOB)).toBeGreaterThan(lifetime(DROP) * 1.5)
    expect(lifetime(GOB)).toBeLessThan(400)
  })

  it('sun and wind dry faster than mist, frost and still air slower', () => {
    expect(dryingRate(SUMMER)).toBeGreaterThan(dryingRate(MIST) * 2.5)
    expect(lifetime(DROP, SUMMER)).toBeLessThan(lifetime(DROP) / 2.5)
    expect(lifetime(DROP, SUMMER)).toBeGreaterThan(10)
    expect(dryingRate(env({ wind: 1 }))).toBeGreaterThan(dryingRate(env({ wind: 0 })) * 1.5)
    expect(dryingRate(env({ season: 'winter', weather: 'overcast' }))).toBeLessThan(dryingRate(env({ season: 'autumn', weather: 'overcast' })))
    expect(dryingRate(env({ weather: 'overcast' }))).toBeGreaterThan(dryingRate(MIST))
    for (const weather of ['clear', 'overcast', 'fog', 'rain', 'snow'] as const) {
      for (const season of ['spring', 'summer', 'autumn', 'lateAutumn', 'winter'] as const) expect(dryingRate(env({ season, weather }))).toBeGreaterThan(0)
    }
  })

  it('in rain nothing stays apart from the wet ground around it for long', () => {
    expect(lifetime(GOB, env({ weather: 'rain', intensity: 1 }))).toBeLessThan(30)
    expect(lifetime(GOB, env({ season: 'winter', weather: 'snow', intensity: 1 }))).toBeLessThan(lifetime(GOB, env({ season: 'winter', weather: 'overcast' })))
  })

  it('the reading of what has dried only ever grows', () => {
    const marks = new WetMarks()
    const before = marks.dried
    wait(marks, 10)
    expect(marks.dried).toBeGreaterThan(before)
    expect(marks.dried - before).toBeCloseTo(dryingRate(MIST) * 10, 6)
  })
})

describe('keeping the marks', () => {
  it('water in the air leaves nothing until it lands', () => {
    const marks = new WetMarks()
    marks.add({ x: 0, z: 0, ...stainOf(GOB) }, 0.7)
    expect(marks.all).toHaveLength(0)
    expect(marks.landed).toBe(0)
    wait(marks, 0.5)
    expect(marks.filmAt(0, 0)).toBe(0)
    wait(marks, 0.5)
    expect(marks.landed).toBe(1)
    // It began to dry when it landed, not when it left the stream.
    expect(marks.filmAt(0, 0)).toBeGreaterThan(stainOf(GOB).film - dryingRate(MIST) * 0.51)
  })

  it('numbers the marks in the order in which they landed', () => {
    const marks = new WetMarks()
    marks.add({ x: 0, z: 0, ...stainOf(DROP) }, 1.2)
    marks.add({ x: 1, z: 0, ...stainOf(DROP) })
    marks.add({ x: 2, z: 0, ...stainOf(DROP) }, 0.4)
    wait(marks, 2)
    expect(marks.all.map(({ x, n }) => [x, n])).toEqual([[1, 0], [2, 1], [0, 2]])
    expect(marks.landed).toBe(3)
  })

  it('digging takes the wet soil away, and says so', () => {
    const marks = new WetMarks()
    marks.add({ x: 0, z: 0, ...stainOf(GOB) })
    marks.add({ x: 2, z: 0, ...stainOf(GOB) })
    const before = marks.erasures
    marks.erase(5, 5, 0.3)
    expect(marks.erasures).toBe(before)
    marks.erase(0.1, 0.1, 0.3)
    expect(marks.erasures).toBe(before + 1)
    expect(marks.filmAt(0, 0)).toBe(0)
    expect(marks.filmAt(2, 0)).toBeGreaterThan(0)
  })

  it('stains that dried by themselves are forgotten without a word', () => {
    const marks = new WetMarks()
    marks.add({ x: 0, z: 0, ...stainOf(DROP) })
    const before = marks.erasures
    wait(marks, lifetime(DROP) + 2)
    expect(marks.all).toHaveLength(0)
    expect(marks.erasures).toBe(before)
  })

  it('the oldest make room when there are too many', () => {
    const marks = new WetMarks()
    for (let n = 0; n < MARKS_KEPT + 10; n++) marks.add({ x: n, z: 0, ...stainOf(GOB) })
    expect(marks.all).toHaveLength(MARKS_KEPT)
    expect(marks.filmAt(0, 0)).toBe(0)
    expect(marks.filmAt(MARKS_KEPT + 9, 0)).toBeGreaterThan(0)
    // Nobody has to draw everything again for that.
    expect(marks.erasures).toBe(0)
  })
})
