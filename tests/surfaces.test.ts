import { existsSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { layerIndex, LAYERS, RELIEF_DEPTH } from '../src/render/surfaces'

const FOLDER = fileURLToPath(new URL('../public/textures/', import.meta.url))

describe('surfaces', () => {
  it('have a picture of their colours and one of their heights each', () => {
    for (const name of LAYERS) for (const file of [`${name}.avif`, `${name}_h.avif`]) expect(existsSync(FOLDER + file), file).toBe(true)
  })

  it('are all used: no picture is downloaded or kept for nothing', () => {
    const known = new Set<string>(LAYERS.flatMap((name) => [`${name}.avif`, `${name}_h.avif`]))
    expect(readdirSync(FOLDER).filter((file) => !known.has(file))).toEqual(['leaves.webp'])
  })

  it('have layers of their own', () => {
    expect(new Set(LAYERS.map(layerIndex)).size).toBe(LAYERS.length)
    expect(Math.max(...LAYERS.map(layerIndex))).toBe(LAYERS.length - 1)
  })

  it('are rough, but not spiky', () => {
    for (const name of LAYERS) {
      expect(RELIEF_DEPTH[name]).toBeGreaterThan(0.001)
      expect(RELIEF_DEPTH[name]).toBeLessThan(0.01)
    }
  })
})
