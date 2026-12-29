import { describe, expect, it } from 'vitest'
import type { Quality } from '../src/config/settings'
import { presetOf } from '../src/render/quality'
import { surfaceMemory } from '../src/render/surfaces'

const MEGABYTE = 1024 * 1024
const ALL = ['low', 'medium', 'high'] as const satisfies readonly Quality[]
const memoryOf = (quality: Quality, handheld: boolean): number => {
  const { textureSize, reliefSize } = presetOf(quality, handheld)
  return surfaceMemory(textureSize, reliefSize) / MEGABYTE
}

describe('surfaces', () => {
  it.each(ALL)('leave a phone enough memory at %s quality', (quality) => {
    expect(memoryOf(quality, true)).toBeLessThan(120)
  })

  it.each(ALL)('leave room for everything else on a graphics card with one gigabyte at %s quality', (quality) => {
    expect(memoryOf(quality, false)).toBeLessThan(256)
  })

  it('are never sharper on a phone than on a computer', () => {
    for (const quality of ALL) {
      const [phone, computer] = [presetOf(quality, true), presetOf(quality, false)]
      expect(phone.textureSize).toBeLessThanOrEqual(computer.textureSize)
      expect(phone.reliefSize).toBeLessThanOrEqual(computer.reliefSize)
    }
  })
})

describe('shadows', () => {
  /** Four bytes for every pixel of both pictures: the one of what is close by and the one of what is far away. */
  const shadowMemory = (quality: Quality, handheld: boolean): number => {
    const { shadowSize, farShadowSize } = presetOf(quality, handheld)
    return ((shadowSize ** 2 + farShadowSize ** 2) * 4) / MEGABYTE
  }

  it.each(ALL)('of what is far away never cost more than those close by at %s quality', (quality) => {
    for (const handheld of [true, false]) {
      const { shadowSize, farShadowSize } = presetOf(quality, handheld)
      expect(farShadowSize).toBeLessThanOrEqual(shadowSize)
      expect(farShadowSize).toBeGreaterThanOrEqual(1024)
    }
  })

  it.each(ALL)('take little of the memory of a phone at %s quality', (quality) => {
    expect(shadowMemory(quality, true)).toBeLessThanOrEqual(20)
  })
})
