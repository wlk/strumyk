import { describe, expect, it } from 'vitest'
import { createLayout } from '../src/world/layout'
import { mireAt, MIRES } from '../src/world/mires'
import { START } from '../src/world/places'
import { isIndoors, onTrail, TOWER } from '../src/world/site'
import { wornAt } from '../src/world/spots/path'
import { FRAMES } from '../src/world/spots/places'
import { bedHeight, halfWidth, ravineWeight, WORLD, zAt } from '../src/world/stream'
import { terrainHeight, terrainMasks, unshapedHeight } from '../src/world/terrain'

/** All places at which there is deep mud, 25 cm apart. */
const muddy = MIRES.flatMap(({ x: middle, half, side, from, reach }) => {
  const places: { readonly x: number; readonly z: number; readonly beyond: number; readonly deep: number; readonly level: number }[] = []
  for (let x = middle - half; x <= middle + half; x += 0.25) for (let beyond = 0; beyond <= reach; beyond += 0.25) {
    const z = zAt(x, side * (halfWidth(x) + from + beyond))
    const deep = mireAt(x, z)
    if (deep > 0) places.push({ x, z, beyond, deep, level: bedHeight(x) + MIRES.find((mire) => mire.x === middle)!.level })
  }
  return places
})
const deepest = muddy.filter(({ deep, beyond }) => deep > 0.95 && beyond > 0.35)

describe('deep mud', () => {
  it('takes up a small part of the banks, in several places of the walk', () => {
    const along = MIRES.reduce((sum, { half }) => sum + 2 * half, 0) / (2 * (WORLD.playMaxX - WORLD.playMinX))
    expect(along).toBeGreaterThan(0.02)
    expect(along).toBeLessThan(0.05)
    for (const mire of MIRES) expect(muddy.filter(({ x, deep }) => Math.abs(x - mire.x) < mire.half && deep > 0.9).length).toBeGreaterThan(20)
  })

  it('lies only where the water is slow', () => {
    for (const { x } of MIRES) expect(ravineWeight(x)).toBeLessThan(0.2)
  })

  it('keeps away from the first steps, from paths, the tower and the places of the photos', () => {
    for (const { x, z } of muddy) {
      expect(Math.abs(x - START.x)).toBeGreaterThan(30)
      expect(onTrail(x, z) + wornAt(x, z)).toBe(0)
      expect(isIndoors(x, z)).toBe(false)
      for (const place of [TOWER, ...Object.values(FRAMES)]) expect(Math.hypot(x - place.x, z - place.z)).toBeGreaterThan(5)
    }
  })

  it('leaves trees, boulders and fallen wood on firm ground', () => {
    const { trees, boulders, wood } = createLayout()
    expect([...trees, ...boulders, ...wood.flatMap(({ nodes }) => nodes)].filter(({ x, z }) => mireAt(x, z) > 0)).toEqual([])
  })

  it('is flat and lies a little above the water', () => {
    for (const { x, z, level } of deepest) {
      expect(terrainHeight(x, z) - level).toBeGreaterThan(-0.06)
      expect(terrainHeight(x, z) - level).toBeLessThan(0.11)
    }
  })

  it('has no step that somebody could stumble over', () => {
    for (const { x, z } of muddy) for (const [dx, dz] of [[0.2, 0], [0, 0.2]] as const) {
      const [now, before] = [terrainHeight, unshapedHeight].map((heightAt) => Math.abs(heightAt(x + dx, z + dz) - heightAt(x, z))) as [number, number]
      expect(now).toBeLessThan(Math.max(0.17, before + 0.001))
    }
  })

  it('is bare wet earth with neither moss nor grass', () => {
    for (const { x, z } of deepest) {
      const { mud, soil, moss } = terrainMasks(x, z)
      expect(Math.min(mud, soil)).toBeGreaterThan(0.9)
      expect(moss).toBeLessThan(0.05)
    }
  })

  it('stands out from the mud that lies along slow water anyway', () => {
    for (let x = 58; x < 78; x += 0.5) for (const side of [-1, 1]) for (const beyond of [0.1, 0.4, 0.8, 1.5]) {
      const z = zAt(x, side * (halfWidth(x) + beyond))
      if (mireAt(x, z) === 0) expect(terrainMasks(x, z).mud * (1 - terrainMasks(x, z).sand)).toBeLessThan(0.75)
    }
  })
})
