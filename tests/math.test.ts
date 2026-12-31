import { describe, expect, it } from 'vitest'
import { driven, fraction, level, levelDistance, levelLength, placedBy, quatFromYaw, steepness, total, vec3 } from '../src/core/math'

describe('seen from above', () => {
  it('heights do not count', () => {
    expect(level(vec3(3, 9, 4))).toEqual(vec3(3, 0, 4))
    expect(levelLength(vec3(3, 9, 4))).toBe(5)
    expect(levelDistance(vec3(1, 7, 1), vec3(4, -2, 5))).toBe(5)
  })
})

describe('a slope', () => {
  it('is as steep as it rises, whatever way it looks', () => {
    for (const way of [0, 0.7, 2, 4]) expect(steepness((x, z) => 5 + 0.3 * (Math.cos(way) * x + Math.sin(way) * z), 3, -8, 0.5)).toBeCloseTo(0.3, 9)
  })
})

describe('a point of a thing', () => {
  it('lies in the world where the thing has been moved, turned and made larger', () => {
    const { x, y, z } = placedBy(vec3(10, 1, 0), quatFromYaw(Math.PI / 2), 2)(vec3(1, 0.5, 0))
    expect([x, y, z].map((v) => Math.round(v * 1e6) / 1e6 + 0)).toEqual([10, 2, -2])
  })
})

describe('something with muscles', () => {
  const MUSCLES = { most: 12, push: 300 } as const
  const go = (goal: number, seconds: number, dt: number) => {
    const way = [{ at: 0, speed: 0 }]
    for (let time = 0; time < seconds; time += dt) way.push(driven(way.at(-1)!, goal, MUSCLES, dt))
    return way
  }

  it('gets to a goal that is far away without a jerk, neither too fast nor beyond it', () => {
    for (const dt of [1 / 144, 1 / 60, 1 / 30]) for (const goal of [-3, 0.4, 2]) {
      const way = go(goal, 0.6, dt)
      expect(way.at(-1)!.at).toBeCloseTo(goal, 6)
      for (const [i, { at, speed }] of way.entries()) {
        expect(Math.abs(speed)).toBeLessThanOrEqual(MUSCLES.most)
        expect(Math.abs(at)).toBeLessThan(Math.abs(goal) + 0.05)
        if (i > 0) expect(Math.abs(speed - way[i - 1]!.speed)).toBeLessThanOrEqual(MUSCLES.push * dt + 1e-9)
      }
    }
  })

  it('stays with a goal that moves slowly', () => {
    let now = { at: 0, speed: 0 }
    for (let i = 1; i < 30; i++) {
      now = driven(now, i * 0.05, MUSCLES, 1 / 60)
      expect(now.at).toBeCloseTo(i * 0.05, 9)
    }
  })

  it('stays where it is while no time passes', () => {
    expect(driven({ at: 1, speed: 2 }, 5, MUSCLES, 0)).toEqual({ at: 1, speed: 2 })
  })
})

describe('numbers', () => {
  it('have a part behind the point, which is never below zero', () => {
    expect(fraction(2.25)).toBe(0.25)
    expect(fraction(-0.25)).toBe(0.75)
  })

  it('are added up', () => {
    expect(total([1, 2, 3.5])).toBe(6.5)
    expect(total([])).toBe(0)
  })
})
