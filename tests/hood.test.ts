import { describe, expect, it } from 'vitest'
import { targetEnvironment } from '../src/config/environment'
import { DEFAULT_SETTINGS, type Weather } from '../src/config/settings'
import { STEP } from '../src/physics/physicsWorld'
import { fallingOn, HoodMotion } from '../src/player/hood'
import { TOWER } from '../src/world/site'
import { SITE_LEVEL } from '../src/world/terrain'

/** How far up the hood is at each step of so many seconds. */
const after = (hood: HoodMotion, falling: number, always: boolean, seconds: number): readonly number[] =>
  Array.from({ length: Math.round(seconds / STEP) }, () => hood.update(falling, always, STEP))
const OUTSIDE = { x: 0, y: 2, z: 0 }
const weather = (kind: Weather, intensity = 0.5): number => fallingOn(OUTSIDE, targetEnvironment({ ...DEFAULT_SETTINGS, season: kind === 'snow' ? 'winter' : 'autumn', weather: kind, intensity }))

describe('the hood of a jacket', () => {
  it('is always up on somebody who likes to wear it, and down on others in dry weather', () => {
    expect(after(new HoodMotion(1), 0, true, 20).every((up) => up === 1)).toBe(true)
    expect(after(new HoodMotion(1), 0, false, 20).every((up) => up === 0)).toBe(true)
  })

  it('is put up when rain or snow begins, even a light one, and let down again some time after the end', () => {
    for (const kind of ['rain', 'snow'] as const) {
      const hood = new HoodMotion(3)
      after(hood, weather('overcast'), false, 5)
      expect(after(hood, weather(kind, 0), false, 15).at(-1)).toBe(1)
      expect(after(hood, weather('overcast'), false, 1).at(-1)).toBe(1)
      expect(after(hood, weather('overcast'), false, 60).at(-1)).toBe(0)
    }
  })

  it('is not needed under a roof', () => {
    const rain = targetEnvironment({ ...DEFAULT_SETTINGS, weather: 'rain', intensity: 1 })
    const inTheHall = { x: TOWER.x, y: SITE_LEVEL + 1.7, z: TOWER.z }
    expect(fallingOn(inTheHall, rain)).toBe(0)
    expect(fallingOn({ ...inTheHall, x: TOWER.x + 8 }, rain)).toBeGreaterThan(0.5)
  })

  it('goes over the head in less than a second, and not in one jump', () => {
    const hood = new HoodMotion(4)
    after(hood, 0, false, 1)
    const way = after(hood, 1, false, 15).filter((up) => up > 0 && up < 1)
    expect(way.length * STEP).toBeGreaterThan(0.3)
    expect(way.length * STEP).toBeLessThan(1)
    expect(way).toEqual([...way].sort((a, b) => a - b))
  })

  it('is not put up by everybody at the same moment', () => {
    const begins = [1, 2, 3, 4].map((seed) => { const hood = new HoodMotion(seed); hood.update(0, false, STEP); return after(hood, 1, false, 15).findIndex((up) => up > 0) })
    expect(Math.max(...begins) - Math.min(...begins)).toBeGreaterThan(0.5 / STEP)
  })

  it('is up already on somebody who comes in the rain', () => {
    expect(new HoodMotion(5).update(1, false, STEP)).toBe(1)
  })

  it('stays as it is in a drizzle: more rain puts it up than lets it down', () => {
    // Slow enough that nobody would still be waiting.
    const drizzle = (hood: HoodMotion): ReadonlySet<number> => new Set(Array.from({ length: 120 / STEP }, (_, n) => hood.update(0.1 + 0.04 * Math.sin((n * STEP * Math.PI) / 20), false, STEP)))
    const [wet, dry] = [new HoodMotion(6), new HoodMotion(6)]
    wet.update(1, false, STEP)
    dry.update(0, false, STEP)
    expect(drizzle(wet)).toEqual(new Set([1]))
    expect(drizzle(dry)).toEqual(new Set([0]))
  })

  it('does not follow every gust: rain that stops for a moment lets nobody take it down, and a few drops put it up on nobody', () => {
    const gusts = (hood: HoodMotion, raining: number, dry: number): ReadonlySet<number> => new Set(Array.from({ length: 60 / STEP }, (_, n) => hood.update((n * STEP) % (raining + dry) < raining ? 1 : 0, false, STEP)))
    const [wet, dry] = [new HoodMotion(6), new HoodMotion(6)]
    wet.update(1, false, STEP)
    dry.update(0, false, STEP)
    expect(gusts(wet, 3, 3)).toEqual(new Set([1]))
    expect(gusts(dry, 0.3, 5)).toEqual(new Set([0]))
  })
})
