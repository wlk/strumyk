import { describe, expect, it } from 'vitest'
import { STEP } from '../src/physics/physicsWorld'
import { WaterSim } from '../src/sim/waterSim'

const [NX, NZ, CELL] = [160, 24, 0.1]
const INFLOW = 0.02

/** A bent brook, all of it so close that it runs at full pace. `rested`: with a player beside it, whose browser saves work where it can. */
const brook = (rested: boolean): WaterSim => {
  const sim = new WaterSim({ nx: NX, nz: NZ, cell: CELL, minX: 0, minZ: 0, bed: (x, z) => -x * 0.012 + Math.min(0.5, Math.abs(z - 1.2 - Math.sin(x * 0.8) * 0.4) * 0.5) })
  if (rested) sim.focusOn(8)
  return sim
}
const run = (sim: WaterSim, seconds: number, inflow = INFLOW, each: () => void = () => undefined) => {
  for (let t = 0; t < seconds; t += STEP) {
    sim.step(STEP, inflow)
    each()
  }
}
const surface = (sim: WaterSim): readonly number[] => [...sim.depth].map((d, c) => (d > 0.004 ? sim.bed[c]! + d : Number.NaN))
/** The greatest difference in height wherever both have water, metres. */
const apart = (a: WaterSim, b: WaterSim): number => {
  const [one, other] = [surface(a), surface(b)]
  return Math.max(...one.map((y, c) => { const gap = Math.abs(y - other[c]!); return Number.isNaN(gap) ? 0 : gap }))
}

describe('water that has become steady', () => {
  const [exact, rested] = [brook(false), brook(true)]
  // Until as much flows out as comes in.
  run(exact, 90)
  run(rested, 90)

  it('is worked out less often', () => {
    let worked = 0
    run(rested, 1, INFLOW, () => { worked += rested.worked })
    run(exact, 1)
    expect(exact.worked).toBe(NX)
    expect(worked / 60).toBeLessThan(NX * 0.5)
  })

  it('stands as high as if it had been worked out all the time, and carries as much', () => {
    expect(apart(exact, rested)).toBeLessThan(0.0005)
    expect(rested.outflowRate()).toBeCloseTo(exact.outflowRate(), 4)
  })

  it('passes on a wave like any other water', () => {
    for (const sim of [exact, rested]) sim.disturb(8, 1.2 + Math.sin(6.4) * 0.4, 0.35, 0.05)
    let [most, wave] = [0, 0]
    const before = surface(exact)
    for (let n = 0; n < 90; n++) {
      run(exact, STEP / 2)
      run(rested, STEP / 2)
      most = Math.max(most, apart(exact, rested))
      wave = Math.max(wave, ...surface(exact).map((y, c) => (Number.isNaN(y - before[c]!) ? 0 : Math.abs(y - before[c]!))))
    }
    expect(wave).toBeGreaterThan(0.01)
    expect(most).toBeLessThan(wave * 0.05)
  })

  it('rises behind a dam just as fast', () => {
    for (const sim of [exact, rested]) sim.setBlockage((add) => { for (let k = 0; k < NZ; k++) add(110, k, 0, 0.2, 0.95) })
    for (const seconds of [2, 10, 20]) {
      run(exact, seconds)
      run(rested, seconds)
      expect(apart(exact, rested), `after ${seconds} s more`).toBeLessThan(0.002)
    }
    expect(rested.depthAt(10.8, 1.2 + Math.sin(8.64) * 0.4)).toBeGreaterThan(0.15)
  })

  it('loses nothing and gains nothing', () => {
    run(rested, 20, INFLOW * 2)
    const { inflow, outflow, seeped } = rested.budget()
    expect(rested.volume()).toBeCloseTo(inflow - outflow - seeped, 3)
  })
})
