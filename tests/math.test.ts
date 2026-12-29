import { describe, expect, it } from 'vitest'
import { fraction, level, levelDistance, levelLength, placedBy, quatFromYaw, steepness, total, vec3 } from '../src/core/math'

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
