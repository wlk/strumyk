import { describe, expect, it } from 'vitest'
import type { WaterField } from '../src/physics/buoyancy'
import type { Sole } from '../src/player/soles'
import { LeafLitter, type LitterPlace, type LooseLeaf } from '../src/sim/litter/leafLitter'

const LEVEL: LitterPlace['ground'] = { minX: 0, minZ: 0, cell: 0.1, nearHeight: () => 0, changeAt: () => 0, onChange: () => () => {} }
const DEPTH = 0.08
const AUTUMN = { wetness: 0.2, wind: 0, snowCover: 0, fallenLeaves: 1 }
const PLAN = { perMetre: 400, reach: 4, size: 1 }
const AWAY: Sole = { x: 3, y: 1, z: 3, yaw: 0 }
/** The puddle is a circle of this size, metres. */
const WIDE = 1.2

/** Level ground with leaves, and a circle of water on it whose surface the test moves. Null is dry. */
const puddle = (start: number | null, flow = 0) => {
  let level = start
  const water: WaterField = { surfaceAt: (x, z) => (Math.hypot(x, z) < WIDE ? level : null), velocityAt: () => ({ x: flow, z: 0 }) }
  const litter = new LeafLitter({ ground: LEVEL, water, depthAt: () => DEPTH }, PLAN)
  litter.follow(0, 0)
  const wait = (seconds: number) => { for (let n = 0; n < seconds * 60; n++) litter.update(1 / 60, [AWAY], AUTUMN) }
  return { litter, wait, rise: (to: number | null) => { level = to } }
}
const inside = (litter: LeafLitter): readonly LooseLeaf[] => litter.leavesNear(0, 0, WIDE - 0.02)
const outside = (litter: LeafLitter): readonly LooseLeaf[] => litter.leavesNear(0, 0, 3).filter(({ x, z }) => Math.hypot(x, z) > WIDE + 0.02)

describe('leaves where rain gathers', () => {
  it('are soaked and sink when the water comes, and only a few float on it', () => {
    const { litter, wait, rise } = puddle(null)
    const [before, around] = [inside(litter).length, outside(litter)]
    rise(0.05)
    wait(3)
    const left = inside(litter)
    expect(left.length).toBeGreaterThan(before * 0.02)
    expect(left.length).toBeLessThan(before * 0.12)
    for (const { y, isResting } of left) {
      expect(y).toBeGreaterThan(0.05)
      expect(y).toBeLessThan(0.06)
      expect(isResting).toBe(true)
    }
    expect(outside(litter)).toEqual(around)
  })

  it('go one after the other, not all at once', () => {
    const { litter, wait, rise } = puddle(null)
    const before = inside(litter).length
    rise(0.015)
    wait(3)
    const half = inside(litter).length
    expect(half).toBeGreaterThan(before * 0.2)
    expect(half).toBeLessThan(before * 0.8)
  })

  it('that float come down with the water, and lie on the ground when it has seeped away', () => {
    const { litter, wait, rise } = puddle(null)
    rise(0.05)
    wait(3)
    const afloat = inside(litter)
    rise(0.03)
    wait(2)
    for (const { y } of inside(litter)) expect(y).toBeLessThan(0.04)
    rise(null)
    wait(2)
    const left = inside(litter)
    expect(left).toHaveLength(afloat.length)
    for (const { y, lift } of left) {
      expect(y).toBeLessThan(0.015)
      expect(lift).toBeCloseTo(y, 5)
    }
  })

  it('float on a puddle that was there before anybody came', () => {
    const [{ litter: dry }, { litter }] = [puddle(null), puddle(0.05)]
    const share = inside(litter).length / inside(dry).length
    expect(share).toBeGreaterThan(0.02)
    expect(share).toBeLessThan(0.12)
    for (const { y } of inside(litter)) expect(y).toBeCloseTo(0.054, 2)
  })

  it('do not lie in water that flows: it takes along those that it reaches', () => {
    const { litter: stream } = puddle(0.05, 0.3)
    expect(inside(stream)).toHaveLength(0)
    const { litter, wait, rise } = puddle(null, 0.3)
    rise(0.05)
    wait(0.5)
    const [start] = [litter.flying]
    expect(start).toBeGreaterThan(5)
    wait(2.5)
    // They have reached the other side, and lie on the leaves there.
    expect(inside(litter).filter(({ isResting }) => isResting)).toHaveLength(0)
  })

  it('a boot presses those that float under water, and they come up again', () => {
    const { litter, wait } = puddle(0.05)
    const before = inside(litter).length
    const lead = (at: (t: number) => Sole) => { for (let n = 0; n <= 20; n++) litter.update(1 / 60, [at(n / 20)], AUTUMN) }
    lead((t) => ({ x: 0, y: 0.2 * (1 - t), z: 0, yaw: 0 }))
    lead((t) => ({ x: 0, y: 0.2 * t, z: 0, yaw: 0 }))
    wait(3)
    const after = inside(litter)
    expect(after).toHaveLength(before)
    for (const { y } of after) expect(y).toBeGreaterThan(0.045)
  })
})
