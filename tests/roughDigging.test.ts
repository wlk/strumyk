import { describe, expect, it } from 'vitest'
import { DIG, Ground } from '../src/world/ground'
import { zAt } from '../src/world/stream'

const flat = () => new Ground({ minX: 50, maxX: 66 })
const SPOT = { x: 58, z: zAt(58, -5) }
/** In the middle of a cell, so that nothing but the soil itself makes one side differ from the other. */
const middle = (ground: Ground, v: number, min: number): number => min + (Math.floor((v - min) / ground.cell) + 0.5) * ground.cell
const centred = (ground: Ground): { readonly x: number; readonly z: number } => ({ x: middle(ground, SPOT.x, ground.minX), z: middle(ground, SPOT.z, ground.minZ) })
const TURNS = Array.from({ length: 16 }, (_, n) => (n / 16) * 2 * Math.PI)
/** How much the ground changed on a circle around a spot. */
const around = (ground: Ground, { x, z }: { readonly x: number; readonly z: number }, radius: number): readonly number[] =>
  TURNS.map((turn) => ground.changeAt(x + Math.cos(turn) * radius, z + Math.sin(turn) * radius))
const spread = (values: readonly number[]): number => {
  const mean = values.reduce((sum, v) => sum + v, 0) / values.length
  return Math.sqrt(values.reduce((sum, v) => sum + (v - mean) ** 2, 0) / values.length)
}
const dugAt = (...spots: readonly { readonly x: number; readonly z: number }[]): Ground => {
  const ground = flat()
  for (const { x, z } of spots) ground.dig(x, z)
  return ground
}

describe('a hole', () => {
  it('has a ragged edge, and a floor that is not even', () => {
    const at = centred(flat())
    const ground = dugAt(at, at, at)
    expect(spread(around(ground, at, DIG.radius * 0.85))).toBeGreaterThan(0.015)
    expect(spread(around(ground, at, DIG.radius * 0.4))).toBeGreaterThan(0.008)
  })

  it('has a floor and walls, and is no bowl', () => {
    const at = centred(flat())
    const ground = dugAt(at, at)
    const mean = (radius: number): number => around(ground, at, radius).reduce((sum, v) => sum + v, 0) / TURNS.length
    // Half way out it is nearly as deep as in the middle, and then it ends soon.
    expect(mean(DIG.radius * 0.5) / mean(0.02)).toBeGreaterThan(0.75)
    expect(mean(DIG.radius * 1.25) / mean(0.02)).toBeLessThan(0.25)
  })

  it('leaves crumbs around it, which are part of the soil', () => {
    const ground = flat()
    const removed = ground.dig(SPOT.x, SPOT.z)
    const outside = [1.15, 1.3, 1.45].flatMap((share) => around(ground, SPOT, DIG.radius * share))
    expect(Math.max(...outside)).toBeGreaterThan(0.004)
    // A few here and there, and no wall that would keep water out of a trench.
    expect(Math.max(...ground.change)).toBeLessThan(0.03)
    expect(outside.filter((v) => v < 0.002).length).toBeGreaterThan(outside.length / 5)
    expect(ground.volumeChange()).toBeCloseTo(-removed, 5)
  })

  it('does not get a wall of crumbs from many scoops', () => {
    const ground = flat()
    for (let n = 0; n < 40; n++) ground.dig(SPOT.x + (n % 4) * 0.2, SPOT.z + Math.floor(n / 4) * 0.02)
    expect(Math.max(...ground.change)).toBeLessThan(0.05)
  })

  it('is no cone when it gets deep', () => {
    const at = centred(flat())
    const ground = dugAt(at, at, at, at, at)
    expect(spread(around(ground, at, DIG.radius))).toBeGreaterThan(0.02)
  })

  it('is the same every time at the same spot, and another one elsewhere', () => {
    const [at, there] = [SPOT, { x: SPOT.x + 1.7, z: SPOT.z }]
    expect(dugAt(at, at).change).toEqual(dugAt(at, at).change)
    const [one, other] = [around(dugAt(at), at, DIG.radius * 0.8), around(dugAt(there), there, DIG.radius * 0.8)]
    expect(spread(one.map((v, n) => v - other[n]!))).toBeGreaterThan(0.005)
  })

  it('gets no towers and shafts from digging on and on', () => {
    const ground = flat()
    for (let n = 0; n < 60; n++) ground.dig(SPOT.x + ((n * 7) % 10) * 0.1, SPOT.z + ((n * 3) % 10) * 0.1)
    let steepest = 0
    for (let dx = 0.1; dx < 0.9; dx += 0.1) for (let dz = 0.1; dz < 0.9; dz += 0.1) {
      steepest = Math.max(steepest, Math.abs(ground.changeAt(SPOT.x + dx, SPOT.z + dz) - ground.changeAt(SPOT.x + dx + 0.1, SPOT.z + dz)))
    }
    expect(steepest).toBeLessThan(0.16)
  })
})

describe('a heap', () => {
  it('has lumps that stick out, but no pits: a row of heaps is a dam, and water would find them', () => {
    const lowest = Array.from({ length: 12 }, (_, n) => {
      const x = 14 + n * 6.3
      const ground = new Ground({ minX: x - 3, maxX: x + 3 })
      for (let across = -1.6; across < 1.7; across += 0.4) ground.heap(x, zAt(x, across), 0.03)
      return Math.min(...Array.from({ length: 13 }, (_, i) => ground.changeAt(x, zAt(x, (i - 6) * 0.1))))
    })
    // A dam without any lumps would be 16 cm high at its lowest place.
    expect(lowest.reduce((sum, height) => sum + height, 0) / lowest.length).toBeGreaterThan(0.13)
  })

  it('is lumpy, and not round like a cake', () => {
    const ground = flat()
    const at = centred(ground)
    for (let n = 0; n < 3; n++) ground.heap(at.x, at.z, 0.02)
    expect(spread(around(ground, at, 0.18))).toBeGreaterThan(0.012)
  })

  it('loses some crumbs, which lie around it and are part of the soil', () => {
    const ground = flat()
    const placed = ground.heap(SPOT.x, SPOT.z, 0.03)
    const outside = [1.35, 1.5, 1.65].flatMap((share) => around(ground, SPOT, DIG.radius * share))
    expect(Math.max(...outside)).toBeGreaterThan(0.004)
    expect(Math.max(...outside)).toBeLessThan(0.03)
    expect(outside.filter((v) => v < 0.002).length).toBeGreaterThan(outside.length / 5)
    expect(ground.volumeChange()).toBeCloseTo(placed, 5)
  })

  it('takes all the soil that it gets, in portions as at once', () => {
    const [whole, parts] = [flat(), flat()]
    expect(whole.heap(SPOT.x, SPOT.z, 0.03)).toBeCloseTo(0.03, 6)
    let placed = 0
    for (let n = 0; n < 4; n++) placed += parts.heap(SPOT.x, SPOT.z, 0.0075)
    expect(placed).toBeCloseTo(0.03, 6)
    expect(parts.volumeChange()).toBeCloseTo(whole.volumeChange(), 5)
    // It is as high as if it had come down in one go.
    expect(Math.abs(parts.changeAt(SPOT.x, SPOT.z) - whole.changeAt(SPOT.x, SPOT.z))).toBeLessThan(0.08)
  })
})
