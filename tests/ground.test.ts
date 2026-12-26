import { describe, expect, it } from 'vitest'
import { DIG, Ground } from '../src/world/ground'
import { terrainHeight } from '../src/world/terrain'
import { zAt } from '../src/world/stream'

const flat = () => new Ground({ minX: 50, maxX: 66 })
const spot = { x: 58, z: zAt(58, -5) }

describe('Ground', () => {
  it('starts as the untouched terrain', () => {
    const ground = flat()
    for (const [x, d] of [[52, 0], [58, -5], [63, 4]] as const) expect(ground.heightAt(x, zAt(x, d))).toBeCloseTo(terrainHeight(x, zAt(x, d)), 1)
  })

  it('a scoop leaves a hole and takes exactly that much soil', () => {
    const ground = flat()
    const before = ground.heightAt(spot.x, spot.z)
    const removed = ground.dig(spot.x, spot.z)
    expect(removed).toBeGreaterThan(0.004)
    expect(ground.heightAt(spot.x, spot.z)).toBeLessThan(before - 0.08)
    expect(ground.volumeChange()).toBeCloseTo(-removed, 5)
  })

  it('heaping the soil up again gives back the same volume', () => {
    const ground = flat()
    const removed = ground.dig(spot.x, spot.z)
    const placed = ground.heap(spot.x + 2, spot.z, removed)
    expect(placed).toBeCloseTo(removed, 6)
    expect(ground.volumeChange()).toBeCloseTo(0, 5)
    expect(ground.heightAt(spot.x + 2, spot.z)).toBeGreaterThan(terrainHeight(spot.x + 2, spot.z) + 0.03)
  })

  it('has a deepest and a highest limit', () => {
    const ground = flat()
    for (let i = 0; i < 60; i++) ground.dig(spot.x, spot.z)
    expect(ground.changeAt(spot.x, spot.z)).toBeGreaterThanOrEqual(-DIG.maxDepth - 1e-6)
    // Only what slides in from the sides can still be taken.
    expect(ground.dig(spot.x, spot.z)).toBeLessThan(0.008)
    for (let i = 0; i < 200; i++) ground.heap(spot.x + 4, spot.z, 0.02)
    expect(ground.changeAt(spot.x + 4, spot.z)).toBeLessThanOrEqual(DIG.maxHeight + 1e-6)
  })

  it('loose soil slumps instead of standing as a wall', () => {
    const ground = flat()
    for (let i = 0; i < 12; i++) ground.dig(spot.x, spot.z)
    let steepest = 0
    for (let dx = -1.5; dx < 1.5; dx += 0.1) {
      const here = ground.changeAt(spot.x + dx, spot.z)
      steepest = Math.max(steepest, Math.abs(here - ground.changeAt(spot.x + dx + 0.1, spot.z)) / 0.1)
    }
    expect(steepest).toBeLessThan(2)
    expect(ground.volumeChange()).toBeLessThan(0)
  })

  it('reports what changed once, for colliders, water and picture', () => {
    const ground = flat()
    const seen: number[] = []
    ground.onChange((area) => seen.push(area.i1 - area.i0))
    ground.dig(spot.x, spot.z)
    expect(seen).toHaveLength(1)
    expect(seen[0]).toBeGreaterThan(3)
  })

  it('ignores places outside the diggable area', () => {
    const ground = flat()
    expect(ground.dig(500, 0)).toBe(0)
    expect(ground.heap(500, 0, 0.1)).toBe(0)
    expect(ground.volumeChange()).toBe(0)
  })

  it('fast water washes heaped soil away, slow water does not', () => {
    const ground = flat()
    ground.heap(spot.x, spot.z, 0.03)
    const top = ground.changeAt(spot.x, spot.z)
    const river = (speed: number) => ({ depth: () => 0.1, speed: () => speed })
    for (let i = 0; i < 20; i++) ground.wash(0.5, river(0.1))
    expect(ground.changeAt(spot.x, spot.z)).toBeCloseTo(top, 6)
    for (let i = 0; i < 20; i++) ground.wash(0.5, river(1.2))
    expect(ground.changeAt(spot.x, spot.z)).toBeLessThan(top * 0.6)
  })
})
