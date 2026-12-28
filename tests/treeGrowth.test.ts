import { describe, expect, it } from 'vitest'
import { length, normalize, sub, type Vec3 } from '../src/core/math'
import { createRandom } from '../src/core/random'
import { growTree, speciesIndex, SPECIES, type Branch, type Species, type TreeSkeleton } from '../src/world/treeSkeleton'

const SEEDS = [3, 11, 42] as const
const named = (name: string): Species => SPECIES[speciesIndex(name)]!
const grown = (name: string): readonly TreeSkeleton[] => SEEDS.map((seed) => growTree(named(name), createRandom(seed)))
const area = (nodes: Branch['nodes'], n = 0): number => nodes[n]!.r ** 2
const rises = ({ nodes }: Branch): number => normalize(sub(nodes.at(-1)!, nodes[0]!)).y
const distanceTo = (nodes: Branch['nodes'], p: Vec3): number => Math.min(...nodes.slice(1).map((b, i) => {
  const a = nodes[i]!
  const way = sub(b, a)
  const t = Math.min(1, Math.max(0, ((p.x - a.x) * way.x + (p.y - a.y) * way.y + (p.z - a.z) * way.z) / length(way) ** 2))
  return length(sub(p, { x: a.x + way.x * t, y: a.y + way.y * t, z: a.z + way.z * t }))
}))
const EVERY = SPECIES.map((species) => [species.name, species] as const)

describe('how trees grow', () => {
  it.each(EVERY)('%s: a trunk parts into limbs that together are as thick as it was', (_, { name, fork }) => {
    if (fork >= 1) return
    for (const { stems, branches } of grown(name)) for (const stem of stems) {
      const end = stem.at(-1)!
      const tops = branches.filter(({ level, nodes }) => level === 1 && length(sub(nodes[0]!, end)) < end.r && nodes.at(-1)!.y > end.y)
      expect(tops.length).toBeGreaterThan(1)
      const share = tops.reduce((sum, { nodes }) => sum + area(nodes, 1), 0) / end.r ** 2
      expect(share).toBeGreaterThan(0.55)
      expect(share).toBeLessThan(1.2)
    }
  })

  it.each(EVERY)('%s: nothing is thicker than the wood it grows out of', (_, { name }) => {
    for (const { branches } of grown(name)) {
      const parents = branches.filter(({ level }) => level < 3)
      for (const { nodes, level } of branches.filter((b) => b.level > 0)) {
        const parent = parents.filter((p) => p.level < level && distanceTo(p.nodes, nodes[0]!) < 0.02)
        expect(parent.length).toBeGreaterThan(0)
        expect(nodes[1]!.r).toBeLessThanOrEqual(Math.max(...parent.flatMap((p) => p.nodes.map(({ r }) => r))))
      }
    }
  })

  it('old oaks, limes and beeches have no trunk to the top, alders do', () => {
    for (const name of ['oak', 'lime', 'beech']) for (const { stems, branches } of grown(name)) {
      expect(stems[0]!.at(-1)!.y).toBeLessThan(named(name).height * 0.7)
      const highest = Math.max(...branches.flatMap(({ nodes }) => nodes.map(({ y }) => y)))
      expect(highest).toBeGreaterThan(named(name).height * 0.85)
    }
    for (const { stems } of grown('alder')) expect(stems[0]!.at(-1)!.y).toBeGreaterThan(named('alder').height * 0.95)
  })

  it('the shade of the forest leaves only dead stubs below the crown', () => {
    for (const name of ['oak', 'beech', 'alder', 'lime']) for (const { branches, tips } of grown(name)) {
      const crown = named(name).clear * named(name).height
      const below = branches.filter(({ level, nodes }) => level > 0 && nodes[0]!.y < crown - 0.5)
      expect(below.length).toBeGreaterThan(0)
      for (const { nodes } of below) {
        expect(length(sub(nodes.at(-1)!, nodes[0]!))).toBeLessThan(1.3)
        for (const { position } of tips) expect(length(sub(position, nodes.at(-1)!))).toBeGreaterThan(0.01)
        // Nobody walks into them.
        expect(nodes[0]!.y).toBeGreaterThan(2.5)
      }
    }
  })

  it('young beeches spread their twigs flat toward the light, oaks to all sides', () => {
    const steepness = (name: string): number => {
      const twigs = grown(name).flatMap(({ branches }) => branches.filter(({ level }) => level === 3)).map((b) => Math.abs(rises(b)))
      return twigs.reduce((sum, r) => sum + r, 0) / twigs.length
    }
    expect(steepness('sapling')).toBeLessThan(steepness('oak') * 0.75)
  })

  it.each(EVERY)('%s: fine twigs begin on its branches and stay above the ground', (_, { name }) => {
    const [tree] = grown(name)
    expect(tree!.twigs.length).toBeGreaterThan(100)
    const carriers = tree!.branches.filter(({ level }) => level === 3)
    for (const { from, to } of tree!.twigs.filter((__, n) => n % 40 === 0)) {
      expect(Math.min(...carriers.map(({ nodes }) => distanceTo(nodes, from)))).toBeLessThan(0.02)
      expect(to.y).toBeGreaterThan(0)
    }
  })

  it.each(EVERY)('%s: roots leave the foot and go into the ground', (_, species) => {
    for (const { roots, stems } of grown(species.name)) {
      if (species.flare < 0.9) { expect(roots).toHaveLength(0); continue }
      expect(roots.length).toBeGreaterThanOrEqual(3)
      for (const { nodes, stem } of roots) {
        const foot = stems[stem]![0]!
        expect(Math.hypot(nodes[0]!.x - foot.x, nodes[0]!.z - foot.z)).toBeLessThan(foot.r * 1.2)
        expect(nodes[0]!.y).toBeGreaterThan(0)
        expect(nodes.at(-1)!.y + nodes.at(-1)!.r).toBeLessThan(-0.2)
      }
    }
  })

  it('has no more parts than the page can make while it loads', () => {
    for (const species of SPECIES) {
      const { branches, twigs } = growTree(species, createRandom(5))
      expect(branches.length, species.name).toBeLessThan(1200)
      expect(twigs.length, species.name).toBeLessThan(4500)
    }
  })
})
