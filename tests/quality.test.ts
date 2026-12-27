import { describe, expect, it } from 'vitest'
import type { Quality } from '../src/config/settings'
import { presetOf } from '../src/render/quality'
import { LAYERS } from '../src/render/textures'

const MEGABYTE = 1024 * 1024
/** Colour and relief of every surface, four bytes for a pixel, and a third more for the smaller versions. */
const surfaceMemory = (size: number): number => (LAYERS.length * size * size * 4 * 2 * 4) / 3 / MEGABYTE

describe('surfaces', () => {
  it.each(['low', 'medium', 'high'] as const)('leave a phone enough memory at %s quality', (quality: Quality) => {
    expect(surfaceMemory(presetOf(quality, true).textureSize)).toBeLessThan(120)
  })

  it('are never sharper on a phone than on a computer', () => {
    for (const quality of ['low', 'medium', 'high'] as const) expect(presetOf(quality, true).textureSize).toBeLessThanOrEqual(presetOf(quality, false).textureSize)
  })
})
