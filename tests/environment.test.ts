import { describe, expect, it } from 'vitest'
import { SEASONS, WEATHERS } from '../src/config/settings'
import { approachEnvironment, skyDistance } from '../src/config/environment'
import { environmentWith } from './weather'

const numbers = (value: unknown): number[] =>
  typeof value === 'number' ? [value] : Array.isArray(value) ? value.flatMap(numbers) : Object.values(value as object).flatMap(numbers)

describe('environment', () => {
  it('gives finite values for every season and weather pair', () => {
    for (const season of SEASONS) for (const weather of WEATHERS) {
      for (const n of numbers(environmentWith({ season, weather }))) expect(Number.isFinite(n)).toBe(true)
    }
  })

  it('the sky settles long before the ice has melted', () => {
    const spring = environmentWith({ season: 'spring', weather: 'clear' })
    let now = environmentWith({ season: 'winter', weather: 'clear' })
    expect(skyDistance(now, spring)).toBeGreaterThan(0.05)
    for (let t = 0; t < 60; t += 0.1) now = approachEnvironment(now, spring, 0.1)
    expect(now.ice).toBeGreaterThan(0.02)
    expect(skyDistance(now, spring)).toBeLessThan(0.002)
  })

  it('rain wets trees, raises inflow, and makes rain only', () => {
    const rain = environmentWith({ weather: 'rain' })
    expect(rain.rainRate).toBeGreaterThan(0.3)
    expect(rain.snowRate).toBe(0)
    expect(rain.treeWetTarget).toBeGreaterThan(0.8)
    expect(rain.inflow).toBeGreaterThan(environmentWith({ weather: 'clear' }).inflow)
  })

  it('winter covers ground and trees with snow; summer has leaves and no snow', () => {
    const winter = environmentWith({ season: 'winter', weather: 'overcast' })
    const summer = environmentWith({ season: 'summer', weather: 'clear' })
    expect(winter.snowCover).toBeGreaterThan(0.5)
    expect(winter.treeSnowTarget).toBeGreaterThan(0.5)
    expect(winter.foliage).toBeLessThan(0.05)
    expect(summer.foliage).toBeGreaterThan(0.9)
    expect(summer.snowCover).toBe(0)
    expect(summer.treeWetTarget).toBe(0)
  })

  it('fog is denser than clear weather and leaves droplets on twigs', () => {
    expect(environmentWith({ weather: 'fog' }).fogDensity).toBeGreaterThan(environmentWith({ weather: 'clear' }).fogDensity * 3)
    expect(environmentWith({ weather: 'fog' }).treeWetTarget).toBeGreaterThan(0.3)
  })

  it('eases toward the target without mutating or overshooting', () => {
    const from = environmentWith({ season: 'summer', weather: 'clear' })
    const copy = structuredClone(from)
    const to = environmentWith({ season: 'winter', weather: 'snow' })
    const mid = approachEnvironment(from, to, 0.5)
    expect(from).toEqual(copy)
    expect(mid.snowCover).toBeGreaterThan(from.snowCover)
    expect(mid.snowCover).toBeLessThan(to.snowCover)
    let state = from
    for (let i = 0; i < 6000; i++) state = approachEnvironment(state, to, 1 / 60)
    expect(state.snowCover).toBeCloseTo(to.snowCover, 2)
    expect(state.fogDensity).toBeCloseTo(to.fogDensity, 3)
  })
})
