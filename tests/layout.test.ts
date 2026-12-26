import { describe, expect, it } from 'vitest'
import { createLayout } from '../src/world/layout'
import { bedHeight, halfWidth, streamDistance, WORLD } from '../src/world/stream'
import { terrainHeight } from '../src/world/terrain'
import { growTree, SPECIES } from '../src/world/treeSkeleton'
import { createRandom } from '../src/core/random'

const layout = createLayout(7)

describe('layout', () => {
  it('is the same for the same seed', () => {
    expect(createLayout(7)).toEqual(layout)
  })

  it('grows a dense forest but keeps the stream bed free of trees', () => {
    expect(layout.trees.length).toBeGreaterThan(300)
    const inside = layout.trees.filter((tree) => Math.abs(streamDistance(tree.x, tree.z)) <= halfWidth(tree.x) * 0.9)
    // Only islands carry trees between the banks, well above the bed.
    for (const { x, z } of inside) expect(terrainHeight(x, z) - bedHeight(x)).toBeGreaterThan(0.3)
    expect(inside.length).toBeLessThan(layout.trees.length / 100)
  })

  it('offers rocks, sticks and branches at both locations within reach', () => {
    for (const [from, to] of [[2, 40], [52, 92]] as const) {
      for (const [kind, least] of [['rock', 14], ['stick', 14], ['branch', 4]] as const) {
        const found = layout.items.filter((i) => i.kind === kind && i.x > from && i.x < to && Math.abs(streamDistance(i.x, i.z)) < WORLD.corridor)
        expect(found.length, `${kind} between ${from} and ${to}`).toBeGreaterThanOrEqual(least)
      }
    }
  })
})

describe('tree skeletons', () => {
  it.each(SPECIES.map((s) => [s.name, s] as const))('%s has finite, tapering, connected branches', (_, species) => {
    const tree = growTree(species, createRandom(3))
    expect(tree.branches.length).toBeGreaterThan(species.stems)
    expect(tree.stems.length).toBe(species.stems)
    for (const branch of tree.branches) {
      expect(branch.nodes.length).toBeGreaterThan(1)
      for (const n of branch.nodes) expect(Number.isFinite(n.x + n.y + n.z + n.r) && n.r > 0).toBe(true)
      expect(branch.nodes.at(-1)!.r).toBeLessThanOrEqual(branch.nodes[0]!.r)
    }
  })
})
