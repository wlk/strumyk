import { describe, expect, it } from 'vitest'
import { approachEnvironment, targetEnvironment } from '../src/config/environment'
import { DEFAULT_SETTINGS, updateSettings } from '../src/config/settings'
import { iceCover } from '../src/sim/ice'

const env = (patch: object) => targetEnvironment(updateSettings(DEFAULT_SETTINGS, patch))

describe('ice', () => {
  it('comes with frost, and most of all with snowfall', () => {
    const winter = env({ season: 'winter', weather: 'clear' }).ice
    const snowyWinter = env({ season: 'winter', weather: 'snow' }).ice
    const snowyAutumn = env({ season: 'lateAutumn', weather: 'snow' }).ice
    expect(winter).toBeGreaterThan(0.2)
    expect(snowyWinter).toBeGreaterThan(winter + 0.3)
    expect(snowyAutumn).toBeGreaterThan(0.3)
    expect(snowyAutumn).toBeLessThan(snowyWinter)
    for (const season of ['spring', 'summer', 'autumn', 'lateAutumn'] as const) expect(env({ season, weather: 'overcast' }).ice, season).toBe(0)
  })

  it('leaves less water flowing', () => {
    expect(env({ season: 'winter', weather: 'snow' }).inflow).toBeLessThan(env({ season: 'winter', weather: 'clear' }).inflow * 0.9)
  })

  it('grows slowly enough to watch', () => {
    const to = env({ season: 'winter', weather: 'snow' })
    let state = env({ season: 'lateAutumn', weather: 'overcast' })
    const after = (seconds: number) => {
      for (let i = 0; i < seconds * 10; i++) state = approachEnvironment(state, to, 0.1)
      return state.ice / to.ice
    }
    expect(after(5)).toBeLessThan(0.3)
    expect(after(85)).toBeGreaterThan(0.9)
  })

  it('starts on calm shallow water and leaves the fast parts open longest', () => {
    expect(iceCover(0, 0, 0.02)).toBe(0)
    const [edge, pool, riffle] = [[0.03, 0.03], [0.12, 0.25], [0.9, 0.06]] as const
    for (const ice of [0.3, 0.6, 1]) {
      expect(iceCover(ice, ...edge)).toBeGreaterThanOrEqual(iceCover(ice, ...pool))
      expect(iceCover(ice, ...pool)).toBeGreaterThanOrEqual(iceCover(ice, ...riffle))
    }
    expect(iceCover(0.3, ...edge)).toBeGreaterThan(0.5)
    expect(iceCover(0.3, ...pool)).toBeLessThan(0.3)
    expect(iceCover(1, ...pool)).toBeGreaterThan(0.9)
    expect(iceCover(1, ...riffle)).toBeLessThan(0.1)
  })
})
