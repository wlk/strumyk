import { describe, expect, it } from 'vitest'
import { float, vec } from '../src/render/glsl'

describe('numbers in shaders', () => {
  it('always have a point, or the graphics card takes them for whole numbers', () => {
    expect([1, -3, 0, 0.25, -0.0625].map(float)).toEqual(['1.0', '-3.0', '0.0', '0.25', '-0.0625'])
  })

  it('are not rounded: what stands in the code is what is drawn', () => {
    expect(Number(float(0.125))).toBe(0.125)
    expect(Number(float(1 / 3))).toBe(1 / 3)
  })

  it('come in twos, threes and fours', () => {
    expect(vec(1, 0.5)).toBe('vec2(1.0, 0.5)')
    expect(vec(...[0.1, 0.2, 3])).toBe('vec3(0.1, 0.2, 3.0)')
  })
})
