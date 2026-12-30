import { beforeAll, describe, expect, it } from 'vitest'
import { add, dot, length, scale, sub, vec3, type Vec3 } from '../src/core/math'
import type { Simulation } from '../src/game/simulation'
import { STEP } from '../src/physics/physicsWorld'
import { aheadOf, rightOf } from '../src/player/head'
import type { MoveIntent } from '../src/player/player'
import { SIDES } from '../src/player/skeleton'
import { beyondHuman } from './handScene'
import { growForest, stoneOf, YAW } from './kickScene'
import { holding, hugeRock, pushed, wayOf, type Pushed } from './pushScene'
import { ofType } from './session'

let sim: Simulation
beforeAll(async () => { sim = await growForest() }, 60_000)

const BACK: Partial<MoveIntent> = { forward: -1 }
/** The hands need this long until they are on the rock, seconds. */
const READY = 1.2
const from = (time: number, wish: Partial<MoveIntent>) => (now: number): Partial<MoveIntent> => (now > time ? wish : {})
const flat = (a: Vec3, b: Vec3): number => Math.hypot(a.x - b.x, a.z - b.z)
const at = (moments: readonly Pushed[], time: number): Pushed => moments.find((moment) => moment.time >= time)!
/** How far the stone went to the right of the walker, metres. */
const asideOf = (moments: readonly Pushed[]): number => dot(sub(moments.at(-1)!.stone, moments[0]!.stone), rightOf(YAW))
const noticesOf = (moments: readonly Pushed[]): readonly string[] => ofType(moments.flatMap(({ events }) => events), 'notice').map(({ notice }) => notice)

describe('the key held in front of a rock by somebody who walks backwards', () => {
  it.each([3, 9, 20, 34])('pulls one of about %d kg along', (mass) => {
    const moments = pushed(sim, { stone: stoneOf(mass), holds: 5, during: () => BACK })
    expect(wayOf(moments)).toBeLessThan(-0.5)
    const [first, last] = [moments[0]!, moments.at(-1)!]
    expect(last.pressing).toBe(true)
    // The walker goes the same way, and the rock neither stays behind nor runs over the feet.
    expect(dot(sub(last.feet, first.feet), aheadOf(YAW))).toBeLessThan(-0.4)
    for (const { feet, stone } of moments.filter(({ time }) => time > READY)) {
      expect(flat(feet, stone)).toBeGreaterThan(0.45)
      expect(flat(feet, stone)).toBeLessThan(1.25)
    }
  })

  it('is no faster than somebody walks backwards with a load, and slower with a heavy one', () => {
    const [light, heavy] = [9, 34].map((mass) => pushed(sim, { stone: stoneOf(mass), holds: 5, during: () => BACK }))
    expect(-wayOf(light!)).toBeGreaterThan(-wayOf(heavy!) * 1.2)
    const speeds = light!.slice(1).map(({ stone }, n) => flat(stone, light![n]!.stone) / STEP)
    expect(Math.max(...speeds)).toBeLessThan(1.4)
  })

  it('is no kick, and the rock lies still until the hands are around it', () => {
    const moments = pushed(sim, { stone: stoneOf(13), holds: 2, during: () => BACK })
    expect(moments.flatMap(({ events }) => [...ofType(events, 'swing'), ...ofType(events, 'strike')])).toEqual([])
    const reached = moments.find(({ pressing }) => pressing)!
    expect(length(sub(reached.stone, moments[0]!.stone))).toBeLessThan(0.02)
  })

  it('is heard, like a push', () => {
    const moments = pushed(sim, { stone: stoneOf(20), holds: 4, during: () => BACK })
    expect(ofType(moments.flatMap(({ events }) => events), 'scrape').length).toBeGreaterThan(2)
  })
})

describe('the way of the walker is the way of the rock', () => {
  it('ahead, back and ahead again, with the key held all the time', () => {
    const stone = stoneOf(12)
    const wish = (time: number): Partial<MoveIntent> => (time < 3 ? { forward: 1 } : time < 7 ? BACK : { forward: 1 })
    const moments = pushed(sim, { stone, holds: 10, during: wish })
    const ways = [[0, 3], [3.6, 7], [7.6, 9.9]].map(([begin, end]) => dot(sub(at(moments, end!).stone, at(moments, begin!).stone), aheadOf(YAW)))
    expect(ways[0]).toBeGreaterThan(0.4)
    expect(ways[1]).toBeLessThan(-0.4)
    expect(ways[2]).toBeGreaterThan(0.3)
    expect(moments.filter(({ time }) => time > READY).every(({ pressing }) => pressing)).toBe(true)
  })

  it.each([['right', 1], ['left', -1]] as const)('to the %s', (_side, right) => {
    const moments = pushed(sim, { stone: stoneOf(9), holds: 4, during: from(1, { right }) })
    expect(asideOf(moments) * right).toBeGreaterThan(0.4)
    expect(moments.at(-1)!.pressing).toBe(true)
  })

  it('and it waits for a walker who does not get on: nothing slips out of the hands', () => {
    for (const right of [1, -1]) {
      let post = false
      const moments = pushed(sim, {
        stone: stoneOf(9), holds: 6,
        during: (time) => {
          if (!post) {
            // Two trunks right beside them, on the side where they want to go: they stand in the notch between them.
            for (const ahead of [-0.22, 0.22]) {
              const { x, y, z } = add(sim.player.feet, add(scale(rightOf(YAW), right * 0.5), scale(aheadOf(YAW), ahead)))
              sim.physics.addCapsule(vec3(x, y - 1, z), vec3(x, y + 1, z), 0.24, { type: 'wood' })
            }
            post = true
          }
          return time > 1 ? { right } : {}
        },
      })
      const [first, last] = [moments[0]!, moments.at(-1)!]
      expect(flat(last.feet, first.feet), 'the walker is stopped').toBeLessThan(0.5)
      expect(moments.filter(({ time }) => time > READY).every(({ pressing }) => pressing), 'the hands hold on').toBe(true)
      expect(Math.max(...moments.map(({ feet, stone }) => flat(feet, stone)))).toBeLessThan(1.3)
    }
  })

  it('without any key it is pushed, as ever, but once it was pulled the hands only hold it', () => {
    expect(wayOf(pushed(sim, { stone: stoneOf(12), holds: 3 }))).toBeGreaterThan(0.4)
    const moments = pushed(sim, { stone: stoneOf(12), holds: 7, during: (time) => (time < 4 ? BACK : {}) })
    expect(flat(at(moments, 6.9).stone, at(moments, 4.8).stone)).toBeLessThan(0.05)
    expect(moments.at(-1)!.pressing).toBe(true)
  })

  it('ends with the key: the rock stays, and the walker stands up', () => {
    // A flat one: a round one rolls on by itself where the ground slopes.
    const moments = pushed(sim, { stone: stoneOf(20), holds: 3, after: 1.5, during: (time) => (time < 3 ? BACK : {}) })
    const [end, last] = [at(moments, 3.4), moments.at(-1)!]
    expect(last.pressing).toBe(false)
    expect(length(sub(last.stone, end.stone))).toBeLessThan(0.03)
    expect(length(sim.hands.bendAt())).toBeLessThan(0.05)
  })
})

describe('hands that pull', () => {
  it.each([3.5, 4, 4.5, 5, 12, 20, 34])('are around both sides of a rock of about %d kg, as far as wrists allow', (mass) => {
    const stone = stoneOf(mass)
    const moments = pushed(sim, { stone, holds: 4, during: () => BACK }).filter(({ time }) => time > 2)
    for (const { pose, stone: middle } of moments) {
      const [left, right] = SIDES.map((side) => dot(sub(pose.get(`${side}:hand`)!.position, middle), rightOf(YAW)))
      expect(left).toBeLessThan(-0.03)
      expect(right).toBeGreaterThan(0.03)
      for (const side of SIDES) {
        expect(length(sub(pose.get(`${side}:hand`)!.position, middle)), side).toBeLessThan(0.42)
        expect(beyondHuman(pose, side).beyond, side).toBeLessThan(18)
      }
    }
  })

  it('take a small rock, too, which is only pushed with a boot', () => {
    const moments = pushed(sim, { stone: stoneOf(4), holds: 5, during: (time) => (time < 2 ? {} : BACK) })
    expect(at(moments, 1.9).sole ?? at(moments, 1.5).sole).not.toBeNull()
    expect(moments.filter(({ time }) => time > 3).every(({ sole }) => sole === null)).toBe(true)
    expect(dot(sub(moments.at(-1)!.stone, at(moments, 3).stone), aheadOf(YAW))).toBeLessThan(-0.3)
  })

  it('cannot do it while they hold something: a boot only pushes, and comes down again', () => {
    holding(sim, stoneOf(3), () => {
      const moments = pushed(sim, { stone: stoneOf(9), holds: 3, during: from(1.5, BACK) })
      expect(moments.at(-1)!.pressing).toBe(false)
      expect(moments.at(-1)!.sole).toBeNull()
      expect(wayOf(moments)).toBeGreaterThan(0)
    })
  })

  it('strain in vain at a rock that is too heavy, and the player is told so once', () => {
    const moments = pushed(sim, { stone: hugeRock(sim), holds: 5, during: () => BACK })
    expect(length(sub(moments.at(-1)!.stone, moments[0]!.stone))).toBeLessThan(0.01)
    expect(moments.at(-1)!.pressing).toBe(true)
    expect(noticesOf(moments)).toEqual(['wontMove'])
  })
})
