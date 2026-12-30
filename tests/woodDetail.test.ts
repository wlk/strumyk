import { describe, expect, it } from 'vitest'
import { cross, dot, length, normalize, sub, vec3, type Vec3 } from '../src/core/math'
import { createLayout, type FallenWood } from '../src/world/layout'
import { fungiOnWood } from '../src/world/mushrooms'
import { terrainHeight } from '../src/world/terrain'
import { grownOn } from '../src/world/woodDetail'

const layout = createLayout()
/** The roots of torn-out trees have tests of their own, see `uprooted.test.ts`. */
const wood = layout.wood.filter(({ wall }) => !wall)
const of = (form: FallenWood['form']): readonly FallenWood[] => wood.filter((piece) => piece.form === form)
const nearestOn = ({ nodes }: FallenWood, p: Vec3): { readonly at: Vec3; readonly r: number; readonly along: Vec3 } =>
  nodes.slice(1).map((b, i) => {
    const a = nodes[i]!
    const way = sub(b, a)
    const t = Math.min(1, Math.max(0, dot(sub(p, a), way) / dot(way, way)))
    return { at: vec3(a.x + way.x * t, a.y + way.y * t, a.z + way.z * t), r: a.r + (b.r - a.r) * t, along: normalize(way) }
  }).toSorted((a, b) => length(sub(p, a.at)) - length(sub(p, b.at)))[0]!

describe('what is left on fallen wood', () => {
  it('trunks still have stubs, and the younger ones limbs', () => {
    const trunks = of('trunk')
    expect(trunks.length).toBeGreaterThan(20)
    const counts = trunks.map((trunk) => grownOn(trunk).length)
    expect(Math.min(...counts)).toBeGreaterThan(0)
    expect(counts.filter((count) => count > 12).length).toBeGreaterThan(5)
  })

  it('everything begins in its trunk, is thinner than it, and only drawn', () => {
    for (const trunk of [...of('trunk'), ...of('bough')]) {
      const parts = grownOn(trunk)
      const roots = parts.filter(({ nodes }) => length(sub(nodes[0]!, nearestOn(trunk, nodes[0]!).at)) < 1e-3)
      expect(roots.length).toBeGreaterThan(0)
      for (const { nodes } of roots) expect(nodes[1]!.r).toBeLessThan(nearestOn(trunk, nodes[0]!).r)
      for (const part of parts) expect(part.solid).toBe(false)
    }
  })

  it('is thin enough to walk through: nothing holds a body back there', () => {
    for (const piece of wood) for (const { nodes } of grownOn(piece)) for (const { r } of nodes) expect(r).toBeLessThan(0.09)
  })

  it('stumps show their main roots, which dive into the ground', () => {
    const stumps = of('stump')
    expect(stumps.length).toBeGreaterThan(5)
    for (const stump of stumps) for (const { nodes } of grownOn(stump)) {
      const [first, last] = [nodes[0]!, nodes.at(-1)!]
      expect(first.y).toBeGreaterThan(terrainHeight(first.x, first.z) - 0.03)
      expect(last.y).toBeLessThan(terrainHeight(last.x, last.z) - 0.1)
    }
    expect(stumps.filter((stump) => grownOn(stump).length > 2).length).toBe(stumps.length)
  })

  it('leaves the top of a trunk free: people walk there', () => {
    for (const trunk of of('trunk')) for (const { nodes } of grownOn(trunk)) {
      const { at, along } = nearestOn(trunk, nodes[0]!)
      if (length(sub(nodes[0]!, at)) > 1e-3) continue
      // A stem that has sunk into the ground: what grows out of it lies beside it.
      const { x, y, z, r } = nodes[1]!
      if (y < terrainHeight(x, z) + r) continue
      const way = normalize(sub(nodes[1]!, nodes[0]!))
      const side = normalize(cross(along, vec3(0, 1, 0)))
      const up = cross(side, along)
      expect(Math.abs(Math.atan2(dot(way, side), dot(way, up)))).toBeGreaterThan(0.55)
    }
  })

  it('does not reach into the ground: limbs broke off or lie on it', () => {
    for (const piece of wood.filter(({ form }) => form !== 'stump')) for (const { nodes } of grownOn(piece)) for (const { x, y, z } of nodes.slice(1)) expect(y).toBeGreaterThan(terrainHeight(x, z) - 0.03)
  })

  it('gives way to the fungi, which would vanish inside a limb', () => {
    const fungi = fungiOnWood(layout)
    expect(fungi.length).toBeGreaterThan(100)
    const near = (piece: FallenWood, by: number): number => fungi.filter((p) => piece.nodes.slice(1).some((b, n) => {
      const a = piece.nodes[n]!
      const way = sub(b, a)
      const t = Math.min(1, Math.max(0, dot(sub(p, a), way) / dot(way, way)))
      return length(sub(p, vec3(a.x + way.x * t, a.y + way.y * t, a.z + way.z * t))) < by + a.r
    })).length
    const covered = (taken: readonly Vec3[]): number => wood.flatMap((piece) => grownOn(piece, taken)).reduce((sum, part) => sum + near(part, 0.03), 0)
    expect(covered([])).toBeGreaterThan(0)
    expect(covered(fungi)).toBe(0)
  })

  it('is the same every time', () => {
    for (const piece of of('trunk')) expect(grownOn(piece)).toEqual(grownOn(piece))
  })

  it('people sawed planks and poles smooth', () => {
    for (const piece of wood.filter(({ form }) => !form)) expect(grownOn(piece)).toHaveLength(0)
  })
})
