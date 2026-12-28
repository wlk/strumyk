import { beforeAll, describe, expect, it } from 'vitest'
import { length, sub } from '../src/core/math'
import type { Simulation } from '../src/game/simulation'
import { growForest, stoneOf, YAW } from './kickScene'
import { pushed, wayOf } from './pushScene'
import { ofType } from './session'

let sim: Simulation
beforeAll(async () => { sim = await growForest() }, 60_000)

describe('the key held in front of a rock', () => {
  it.each([2, 6, 13, 20, 30])('pushes one of about %d kg ahead, and the walker goes along', (mass) => {
    const moments = pushed(sim, { stone: stoneOf(mass), holds: 4 })
    expect(wayOf(moments)).toBeGreaterThan(0.25)
    // It goes where hands push it: nothing rolls away from them.
    const last = moments.at(-1)!
    expect(last.pressing).toBe(true)
    expect(Math.hypot(last.stone.x - last.feet.x, last.stone.z - last.feet.z)).toBeLessThan(1.2)
  })

  it('moves heavy ones more slowly than light ones', () => {
    const [light, middle, heavy] = [6, 20, 30].map((mass) => wayOf(pushed(sim, { stone: stoneOf(mass), holds: 4 })))
    expect(light).toBeGreaterThan(middle! * 1.2)
    expect(middle).toBeGreaterThan(heavy! * 1.2)
  })

  it('is no kick: the leg stays on the ground, nothing swings, and the rock lies still until the hands are on it', () => {
    const moments = pushed(sim, { stone: stoneOf(13), holds: 2 })
    expect(moments.flatMap(({ events }) => [...ofType(events, 'swing'), ...ofType(events, 'strike')])).toEqual([])
    const reached = moments.find(({ pressing }) => pressing)!
    expect(length(sub(reached.stone, moments[0]!.stone))).toBeLessThan(0.02)
  })

  it('a tap still kicks, as fast as ever', () => {
    const moments = pushed(sim, { stone: stoneOf(13), holds: 0.1, after: 1 })
    expect(moments.some(({ pressing }) => pressing)).toBe(false)
    const hit = moments.find(({ events }) => ofType(events, 'strike').length > 0)!
    expect(hit.time).toBeLessThan(0.34)
  })

  it('ends when the key is let go: the rock stops, and the walker stands up', () => {
    const moments = pushed(sim, { stone: stoneOf(13), holds: 3, after: 1.5 })
    const [end, last] = [moments.find(({ time }) => time > 3.4)!, moments.at(-1)!]
    expect(last.pressing).toBe(false)
    expect(length(sub(last.stone, end.stone))).toBeLessThan(0.03)
    expect(length(sim.hands.bendAt())).toBeLessThan(0.05)
  })
})

describe('the way of a rock that is pushed', () => {
  it('turns to where the walker looks', () => {
    const moments = pushed(sim, { stone: stoneOf(9), holds: 5, during: (time) => ({ yaw: YAW + 0.3 * Math.min(3, Math.max(0, time - 1)) }) })
    const [from, to] = [moments[0]!.stone, moments.at(-1)!.stone]
    // YAW looks along -x, and somebody who turns left from there goes toward +z.
    expect(to.z - from.z).toBeGreaterThan(0.4)
    expect(moments.at(-1)!.pressing).toBe(true)
  })

  it.each([['steps back', { forward: -1 }], ['jumps', { jump: true }]] as const)('ends when the walker %s, until the key is pressed again', (_what, wish) => {
    const moments = pushed(sim, { stone: stoneOf(9), holds: 2.6, during: (time) => (time > 1.5 && time < 1.7 ? wish : {}) })
    expect(moments.find(({ time }) => time > 1.45)!.pressing).toBe(true)
    expect(moments.filter(({ time }) => time > 1.75).some(({ pressing, kicking }) => pressing || kicking)).toBe(false)
  })

  it('is heard, and more of it when the rock is heavy', () => {
    const [light, heavy] = [8, 26].map((mass) => ofType(pushed(sim, { stone: stoneOf(mass), holds: 4 }).flatMap(({ events }) => events), 'scrape'))
    for (const scrapes of [light!, heavy!]) expect(scrapes.length).toBeGreaterThan(2)
    expect(light!.length).toBeGreaterThan(heavy!.length)
    expect(heavy!.at(-1)!.strength).toBeGreaterThan(light!.at(-1)!.strength + 0.2)
    for (const { strength } of [...light!, ...heavy!]) expect(strength).toBeLessThanOrEqual(1)
  })
})
