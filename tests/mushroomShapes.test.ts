import type * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { MUSHROOMS, type MushroomKind } from '../src/config/mushrooms'
import { vec3 } from '../src/core/math'
import { sheetsOf } from '../src/render/mushrooms/models'
import { joinBodies } from '../src/render/mushrooms/mushroomsView'
import { buildBody, PART, type Body } from '../src/render/mushrooms/sheets'
import { createLayout } from '../src/world/layout'
import { growMushrooms, type Mushroom } from '../src/world/mushrooms'
import { terrainHeight } from '../src/world/terrain'

const SHELVES: readonly MushroomKind[] = ['oysterMushroom', 'tinderFungus']
const SEEDS = Array.from({ length: 12 }, (_, n) => n * 7919 + 3)
const grown = (kind: MushroomKind, seed: number, size = 1): Body => buildBody(sheetsOf({ kind, seed, size, out: SHELVES.includes(kind) ? vec3(1, 0, 0) : vec3(0, 1, 0) }))

const joined = (some: readonly Mushroom[], originX: number): THREE.BufferGeometry => {
  const work = joinBodies(some, some.map((one) => buildBody(sheetsOf(one))), originX)
  for (;;) {
    const step = work.next()
    if (step.done) return step.value
  }
}

interface Corner { readonly x: number; readonly y: number; readonly z: number; readonly up: number; readonly part: number }
const cornersOf = ({ position, normal, skin }: Body): readonly Corner[] =>
  Array.from({ length: position.length / 3 }, (_, n) => ({ x: position[n * 3]!, y: position[n * 3 + 1]!, z: position[n * 3 + 2]!, up: normal[n * 3 + 1]!, part: skin[n * 4 + 2]! }))
const mean = (values: readonly number[]): number => values.reduce((a, b) => a + b, 0) / values.length

/** Height above the ground and width of the cap of a grown one, metres. */
const MEASURES: Readonly<Record<MushroomKind, { readonly high: readonly [number, number]; readonly wide: readonly [number, number] }>> = {
  elfCup: { high: [0.008, 0.05], wide: [0.015, 0.07] },
  morel: { high: [0.06, 0.16], wide: [0.03, 0.07] },
  chanterelle: { high: [0.03, 0.09], wide: [0.03, 0.11] },
  pennyBun: { high: [0.08, 0.18], wide: [0.09, 0.17] },
  flyAgaric: { high: [0.09, 0.2], wide: [0.06, 0.17] },
  honeyFungus: { high: [0.05, 0.13], wide: [0.025, 0.075] },
  cloudedFunnel: { high: [0.05, 0.12], wide: [0.07, 0.17] },
  oysterMushroom: { high: [0.002, 0.07], wide: [0.08, 0.24] },
  velvetShank: { high: [0.025, 0.075], wide: [0.02, 0.065] },
  tinderFungus: { high: [0.03, 0.17], wide: [0.1, 0.32] },
}

describe('shapes of mushrooms', () => {
  it.each(MUSHROOMS)('%s: whole, and as large as in nature', (kind) => {
    for (const seed of SEEDS) {
      const body = grown(kind, seed)
      for (const [name, values] of Object.entries(body)) expect((values as Float32Array).every(Number.isFinite), name).toBe(true)
      expect(Math.max(...body.index)).toBeLessThan(body.position.length / 3)
      const corners = cornersOf(body)
      const { high, wide } = MEASURES[kind]
      const top = Math.max(...corners.map(({ y }) => y))
      const width = Math.max(...corners.map(({ z }) => z)) - Math.min(...corners.map(({ z }) => z))
      expect(top, `height, ${seed}`).toBeGreaterThan(high[0])
      expect(top, `height, ${seed}`).toBeLessThan(high[1])
      expect(width, `width, ${seed}`).toBeGreaterThan(wide[0])
      expect(width, `width, ${seed}`).toBeLessThan(wide[1])
    }
  })

  it.each(MUSHROOMS)('%s: its skin looks outward', (kind) => {
    const corners = cornersOf(grown(kind, 5))
    const of = (part: number) => corners.filter((corner) => corner.part === part).map(({ up }) => up)
    expect(mean(of(PART.top))).toBeGreaterThan(kind === 'morel' ? 0.05 : 0.3)
    if (of(PART.under).length > 0) expect(mean(of(PART.under))).toBeLessThan(-0.2)
  })

  /** Rows of the stem, which is always the first skin: the middle of each row, and its corners seen from there. */
  const stemRows = (one: Parameters<typeof sheetsOf>[0]) => {
    const [stem] = sheetsOf(one)
    const { position, normal } = buildBody([stem!])
    return Array.from({ length: stem!.rows + 1 }, (_, row) => {
      const corners = Array.from({ length: stem!.sides }, (__, side) => (row * stem!.sides + side) * 3)
      const middle = [0, 1, 2].map((k) => mean(corners.map((at) => position[at + k]!)))
      return corners.map((at) => ({ spoke: [0, 1, 2].map((k) => position[at + k]! - middle[k]!), normal: [0, 1, 2].map((k) => normal[at + k]!) }))
    })
  }
  const dot = (a: readonly number[], b: readonly number[]): number => a.reduce((sum, v, k) => sum + v * b[k]!, 0)

  it('stems look outward too, or their shadow falls into them', () => {
    for (const kind of MUSHROOMS) if (!SHELVES.includes(kind)) {
      for (const row of stemRows({ kind, seed: 5, size: 1, out: vec3(0, 1, 0) })) for (const { spoke, normal } of row) expect(dot(spoke, normal) / Math.hypot(...spoke), kind).toBeGreaterThan(0)
    }
  })

  it('stems are not twisted, wherever they leave the wood', () => {
    const twisted = growMushrooms(createLayout()).filter((one) => !one.soil && !SHELVES.includes(one.kind)).filter((one) => {
      const rows = stemRows(one)
      return rows.slice(1).some((row, n) => row.some(({ spoke }, side) => {
        const before = rows[n]![side]!.spoke
        return dot(spoke, before) < 0.6 * Math.hypot(...spoke) * Math.hypot(...before)
      }))
    })
    expect(twisted.map(({ kind, out }) => `${kind} toward ${out.x.toFixed(2)}, ${out.y.toFixed(2)}, ${out.z.toFixed(2)}`)).toEqual([])
  })

  it('those in the soil reach down to it through the leaves', () => {
    const hanging = growMushrooms(createLayout()).filter(({ soil }) => soil).filter((one) => {
      const { position } = buildBody(sheetsOf(one))
      const lowest = position.reduce((low, value, n) => (n % 3 === 1 ? Math.min(low, value) : low), Infinity)
      return one.at.y + lowest > terrainHeight(one.at.x, one.at.z)
    })
    expect(hanging.map(({ kind }) => kind)).toEqual([])
  })

  it('stems reach into the ground', () => {
    for (const kind of MUSHROOMS) if (!SHELVES.includes(kind)) expect(Math.min(...cornersOf(grown(kind, 11)).map(({ y }) => y)), kind).toBeLessThan(-0.008)
  })

  it('shelves turn away from the wood', () => {
    for (const kind of SHELVES) {
      const across = cornersOf(grown(kind, 3)).map(({ x }) => x)
      expect(Math.max(...across), kind).toBeGreaterThan(-Math.min(...across) * 1.7)
    }
  })

  it('no two are alike, and the same seed gives the same one', () => {
    for (const kind of MUSHROOMS) {
      expect(grown(kind, 1).position, kind).toEqual(grown(kind, 1).position)
      expect(grown(kind, 1).position, kind).not.toEqual(grown(kind, 2).position)
    }
  })

  it('a strip holds every corner of its mushrooms, each with the place where it stands', () => {
    const some = growMushrooms(createLayout()).slice(0, 9)
    const geometry = joined(some, 100)
    const [position, root, { center, radius }] = [geometry.getAttribute('position'), geometry.getAttribute('aRoot'), geometry.boundingSphere!]
    const corners = Array.from({ length: position.count }, (_, n) => ({ x: position.getX(n), y: position.getY(n), z: position.getZ(n), n }))
    expect(Math.max(...corners.map(({ x, y, z, n }) => Math.hypot(x - root.getX(n), y - root.getY(n), z - root.getZ(n))))).toBeLessThan(0.3)
    expect(Math.max(...corners.map(({ x, y, z }) => Math.hypot(x - center.x, y - center.y, z - center.z)))).toBeLessThan(radius)
    const stands = new Set(corners.map(({ n }) => root.getX(n)))
    expect([...stands].toSorted()).toEqual([...new Set(some.map(({ at }) => Math.fround(at.x - 100)))].toSorted())
    expect(Math.max(...geometry.getIndex()!.array)).toBe(position.count - 1)
  })

  it('all within sight cost less than a few trees', () => {
    const mushrooms = growMushrooms(createLayout())
    const strips = Map.groupBy(mushrooms, ({ at }) => Math.floor(at.x / 16))
    const triangles = new Map(strips.entries().map(([n, some]) => {
      return [n, joined(some, n * 16).getIndex()!.count / 3]
    }))
    for (const n of triangles.keys()) {
      const seen = [-2, -1, 0, 1, 2].reduce((sum, step) => sum + (triangles.get(n + step) ?? 0), 0)
      expect(seen).toBeLessThan(160_000)
    }
  })
})
