import { describe, expect, it } from 'vitest'
import { DRY, shakeLoad, updateLoad, type LoadClimate } from '../src/sim/treeLoad'

const climate = (patch: Partial<LoadClimate>): LoadClimate =>
  ({ treeWetTarget: 0, treeSnowTarget: 0, rainRate: 0, snowRate: 0, settling: false, ...patch })
const after = (seconds: number, load = DRY, c = climate({})) => {
  let state = load
  for (let t = 0; t < seconds; t += 0.1) state = updateLoad(state, c, 0.1)
  return state
}

describe('tree load', () => {
  it('a dry tree releases nothing', () => {
    expect(shakeLoad(DRY, 1).drops).toBe(0)
    expect(shakeLoad(DRY, 1).snow).toBe(0)
  })

  it('a wet tree releases drops, fewer with every shake', () => {
    const first = shakeLoad({ wet: 1, snow: 0 }, 1)
    const second = shakeLoad(first.load, 1)
    expect(first.drops).toBeGreaterThan(0.4)
    expect(second.drops).toBeLessThan(first.drops)
    expect(second.load.wet).toBeGreaterThanOrEqual(0)
  })

  it('a snowy tree releases snow', () => {
    const shaken = shakeLoad({ wet: 0, snow: 1 }, 1)
    expect(shaken.snow).toBeGreaterThan(0.4)
    expect(shaken.load.snow).toBeLessThan(0.6)
  })

  it('rain and snowfall refill; dry air does not', () => {
    expect(after(60, DRY, climate({ treeWetTarget: 1, rainRate: 1 })).wet).toBeGreaterThan(0.8)
    expect(after(90, DRY, climate({ treeSnowTarget: 1, snowRate: 1 })).snow).toBeGreaterThan(0.6)
    // Winter without snowfall: a shaken tree stays bare.
    expect(after(60, DRY, climate({ treeSnowTarget: 0.7 })).snow).toBeLessThan(0.02)
  })

  it('a change of season settles quickly, and thaw removes snow', () => {
    expect(after(8, DRY, climate({ treeSnowTarget: 0.7, settling: true })).snow).toBeGreaterThan(0.6)
    expect(after(60, { wet: 0, snow: 1 }, climate({ treeSnowTarget: 0 })).snow).toBeLessThan(0.1)
  })

  it('stays inside 0..1', () => {
    let load = DRY
    for (let i = 0; i < 500; i++) {
      load = updateLoad(i % 7 ? load : shakeLoad(load, 5).load, climate({ treeWetTarget: 1, treeSnowTarget: 1, rainRate: 9, snowRate: 9, settling: i % 2 === 0 }), 0.5)
      expect(load.wet).toBeGreaterThanOrEqual(0)
      expect(load.wet).toBeLessThanOrEqual(1)
      expect(load.snow).toBeGreaterThanOrEqual(0)
      expect(load.snow).toBeLessThanOrEqual(1)
    }
  })
})
