import { describe, expect, it } from 'vitest'
import { SiltMap } from '../src/render/siltMap'
import { Silt } from '../src/sim/silt'
import { WaterSim } from '../src/sim/waterSim'

/** A pond of 4 m × 4 m, and a map that shows 20 of its 40 columns. */
const scene = () => {
  const sim = new WaterSim({ nx: 40, nz: 40, cell: 0.1, minX: 0, minZ: 0, bed: () => 0, seepage: 0, closed: true })
  sim.fillTo(0.2)
  const silt = new Silt(sim)
  const map = new SiltMap(silt, 20, sim.nz)
  const texels = (): Uint8Array => map.texture.image.data as Uint8Array
  return { sim, silt, map, texels, muddyTexels: (): number => texels().reduce((count, value) => count + (value > 0 ? 1 : 0), 0) }
}

describe('the silt as the water surface sees it', () => {
  it('is empty and costs no upload while the water is clear', () => {
    const { map, muddyTexels } = scene()
    const version = map.texture.version
    expect(map.update(0)).toBe(false)
    expect(map.update(15)).toBe(false)
    expect(muddyTexels()).toBe(0)
    expect(map.texture.version).toBe(version)
  })

  it('shows the cloud cell by cell, where the map is', () => {
    const { sim, silt, map, texels, muddyTexels } = scene()
    silt.stir(2.85, 2.05, 0.5, 0.8)
    // The cloud lies beyond the first twenty columns.
    expect(map.update(0)).toBe(false)
    expect(muddyTexels()).toBe(0)
    expect(map.update(15)).toBe(true)
    expect(texels()[(28 - 15) * sim.nz + 20]).toBe(Math.round(silt.at(2.85, 2.05) * 255))
    expect(texels()[(28 - 15) * sim.nz + 20]).toBeGreaterThan(150)
    let muddy = 0
    for (let i = 15; i < 35; i++) for (let k = 0; k < sim.nz; k++) if (Math.round(silt.cloud[i * sim.nz + k]! * 255) > 0) muddy++
    expect(muddyTexels()).toBe(muddy)
    expect(muddy).toBeGreaterThan(20)
  })

  it('follows the cloud as it thins out, and is empty again when it has sunk', () => {
    const { silt, map, texels, muddyTexels } = scene()
    silt.stir(1, 2, 0.5, 0.8)
    map.update(0)
    const [before, version] = [texels()[10 * 40 + 20]!, map.texture.version]
    // Nothing has changed: nothing is written.
    map.update(0)
    expect(map.texture.version).toBe(version)
    for (let t = 0; t < 10; t += 1 / 60) silt.update(1 / 60)
    expect(map.update(0)).toBe(true)
    expect(map.texture.version).toBeGreaterThan(version)
    expect(texels()[10 * 40 + 20]).toBeLessThan(before)
    for (let t = 0; t < 150; t += 1 / 60) silt.update(1 / 60)
    expect(silt.murky).toBe(false)
    expect(map.update(0)).toBe(false)
    expect(muddyTexels()).toBe(0)
  })
})
