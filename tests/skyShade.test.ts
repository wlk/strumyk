import { describe, expect, it } from 'vitest'
import { vec3 } from '../src/core/math'
import { Figure, type Posture } from '../src/player/figure'
import { NO_GRIPS } from '../src/player/grips'
import { castSkyShade, clearSkyShade, columnsOf, shadeUniforms } from '../src/render/skyShade'

const at = (x: number, level: number, ground: number | null = 0): Posture => ({
  feet: vec3(x, 0, 0), level: vec3(x, level, 0), yaw: 0, pitch: 0, motion: vec3(0, 0, 0), grounded: ground !== null,
  stride: { count: 0, progress: 0, length: 0.78 }, footing: () => ground, grips: NO_GRIPS, thrown: false, free: 2, kick: null,
})
const pose = (posture: Posture) => {
  const figure = new Figure()
  return Array.from({ length: 60 }, () => figure.update(posture, 1 / 60)).at(-1)!
}

describe('shade under an open sky', () => {
  it('comes from a trunk above two legs that reach the ground', () => {
    const [trunk, ...legs] = columnsOf(pose(at(3, 1.64)))
    expect(trunk!.x).toBeCloseTo(3, 1)
    expect(trunk!.top).toBeGreaterThan(1.6)
    expect(trunk!.top).toBeLessThan(1.95)
    expect(legs).toHaveLength(2)
    for (const leg of legs) {
      expect(leg.bottom).toBeCloseTo(0, 2)
      expect(leg.top).toBeGreaterThan(trunk!.bottom)
    }
  })

  it('gets lower when the player crouches', () => {
    expect(columnsOf(pose(at(0, 0.86)))[0]!.top).toBeLessThan(columnsOf(pose(at(0, 1.64)))[0]!.top - 0.6)
  })

  it('follows the body in every shader, and goes away with it', () => {
    castSkyShade(pose(at(7, 1.64)))
    expect(shadeUniforms.uShadeAt.value[0]!.x).toBeCloseTo(7, 1)
    expect(shadeUniforms.uShadeSpan.value[0]!.y).toBeGreaterThan(1.6)
    clearSkyShade()
    for (const { z: radius } of shadeUniforms.uShadeAt.value) expect(radius).toBe(0)
  })
})
