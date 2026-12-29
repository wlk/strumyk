import { describe, expect, it } from 'vitest'
import { BLOCK, clodsIn, type Lying } from '../src/render/clods/clodsLying'
import { NUMBERS } from '../src/render/clods/clodNumbers'
import { Ground } from '../src/world/ground'
import { terrainHeight } from '../src/world/terrain'
import { halfWidth, zAt } from '../src/world/stream'

/** Open ground beside the stream, metres. */
const [X, BESIDE] = [52.5, -4]
const Z = zAt(X, BESIDE)
interface Seen { readonly x: number; readonly y: number; readonly z: number; readonly radius: number; readonly ochre: number }
const seenIn = (rows: Float32Array): readonly Seen[] =>
  Array.from({ length: rows.length / NUMBERS }, (_, n) => ({ x: rows[n * NUMBERS]!, y: rows[n * NUMBERS + 1]!, z: rows[n * NUMBERS + 2]!, radius: rows[n * NUMBERS + 8]!, ochre: rows[n * NUMBERS + 11]! }))
/** All that lie within `reach` metres of a spot. */
const around = (ground: Ground, x: number, z: number, reach = 1.2, share = 1): { readonly crumbs: readonly Seen[]; readonly clods: readonly Seen[]; readonly all: readonly Seen[] } => {
  const [i0, i1] = [x - reach, x + reach].map((at) => Math.floor((at - ground.minX) / ground.cell / BLOCK)) as [number, number]
  const [k0, k1] = [z - reach, z + reach].map((at) => Math.floor((at - ground.minZ) / ground.cell / BLOCK)) as [number, number]
  const blocks: Lying[] = []
  for (let i = i0; i <= i1; i++) for (let k = k0; k <= k1; k++) blocks.push(clodsIn(ground, i * BLOCK, k * BLOCK, share))
  const near = (rows: (lying: Lying) => Float32Array): readonly Seen[] => blocks.flatMap((block) => seenIn(rows(block))).filter((clod) => Math.hypot(clod.x - x, clod.z - z) < reach)
  const [crumbs, clods] = [near(({ crumbs }) => crumbs), near(({ clods }) => clods)]
  return { crumbs, clods, all: [...crumbs, ...clods] }
}
const stretch = (minX = 45): Ground => new Ground({ minX, maxX: 60 })

describe('clods on ground that somebody has dug', () => {
  it('are nowhere else', () => {
    expect(around(stretch(), X, Z).all).toHaveLength(0)
    const ground = stretch()
    ground.dig(X, Z)
    expect(around(ground, X + 3, Z).all).toHaveLength(0)
  })

  it('lie in a hole and around it: many crumbs and a few larger ones', () => {
    const ground = stretch()
    ground.dig(X, Z)
    const { crumbs, clods, all } = around(ground, X, Z)
    expect(crumbs.length).toBeGreaterThan(50)
    expect(clods.length).toBeGreaterThan(3)
    expect(crumbs.length).toBeGreaterThan(clods.length * 4)
    expect(all.filter(({ x, z }) => Math.hypot(x - X, z - Z) > 0.36).length).toBeGreaterThan(15)
    expect(Math.max(...all.map(({ radius }) => radius))).toBeLessThan(0.07)
  })

  it('cover a heap more densely than a hole', () => {
    const [hole, heap] = [stretch(), stretch()]
    hole.dig(X, Z)
    heap.heap(X, Z, 0.03)
    expect(around(heap, X, Z).all.length).toBeGreaterThan(around(hole, X, Z).all.length * 1.2)
  })

  it('lie on the ground as it was before: the picture adds what was dug, while it moves', () => {
    const ground = stretch()
    ground.heap(X, Z, 0.06)
    for (const { x, y, z } of around(ground, X, Z).all) expect(Math.abs(y - terrainHeight(x, z))).toBeLessThan(0.03)
  })

  it('are of yellow earth deep down, and of dark earth at the top', () => {
    const ground = stretch()
    ground.dig(X, Z)
    const share = (): number => { const inside = around(ground, X, Z, 0.22).all; return inside.filter(({ ochre }) => ochre > 0.5).length / inside.length }
    const above = share()
    for (let n = 0; n < 4; n++) ground.dig(X, Z)
    expect(above).toBeLessThan(0.35)
    expect(share()).toBeGreaterThan(0.45)
  })

  it('are the same for everybody, however much of the forest they know', () => {
    const [one, other] = [stretch(45), stretch(48)]
    for (const ground of [one, other]) { ground.dig(X, Z); ground.heap(X + 0.9, Z, 0.03) }
    const [a, b] = [around(one, X, Z), around(other, X, Z)].map(({ all }) => all.map(({ x, z, radius }) => `${x.toFixed(3)} ${z.toFixed(3)} ${radius.toFixed(4)}`).sort())
    expect(a!.length).toBeGreaterThan(100)
    expect(a).toEqual(b)
  })

  it('mostly stay where they are when more soil comes', () => {
    const ground = stretch()
    ground.heap(X, Z, 0.03)
    const before = around(ground, X, Z).all
    ground.heap(X, Z, 0.02)
    const after = new Set(around(ground, X, Z).all.map(({ x, z }) => `${x.toFixed(4)} ${z.toFixed(4)}`))
    const stayed = before.filter(({ x, z }) => after.has(`${x.toFixed(4)} ${z.toFixed(4)}`)).length
    expect(stayed).toBeGreaterThan(before.length * 0.65)
  })

  it('are not in the sand of the stream', () => {
    const ground = stretch()
    const middle = zAt(X, 0)
    expect(halfWidth(X)).toBeGreaterThan(0.5)
    ground.dig(X, middle)
    expect(around(ground, X, middle, 0.4).all).toHaveLength(0)
  })

  it('are fewer on a slow computer, and those are where the others see them, too', () => {
    const ground = stretch()
    ground.heap(X, Z, 0.03)
    const [few, many] = [around(ground, X, Z, 1.2, 0.35).all, around(ground, X, Z).all]
    expect(few.length).toBeLessThan(many.length * 0.5)
    expect(few.length).toBeGreaterThan(many.length * 0.2)
    const known = new Set(many.map(({ x, z }) => `${x} ${z}`))
    for (const { x, z } of few) expect(known.has(`${x} ${z}`)).toBe(true)
  })
})
