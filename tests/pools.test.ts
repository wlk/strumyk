import { beforeAll, describe, expect, it } from 'vitest'
import { loadRapier } from '../src/physics/physicsWorld'
import { createLayout } from '../src/world/layout'
import { isFlooded, stillLevel } from '../src/world/pools'
import { BEAVER_DAM, centerZ, streamDistance, zAt } from '../src/world/stream'
import { LODGE } from '../src/world/structures'
import { SPECIES } from '../src/world/treeSkeleton'
import { streamScene } from './streamScene'

const layout = createLayout()
/** The beaver pond, the pond in the forest and the lake: stretches of the stream that hold them, metres. */
const POOLS = [['the beaver pond', -250, -164], ['the pond', 112, 152], ['the lake', 598, 668]] as const
/** Nobody sees that something stands in so little water, metres. */
const DAMP = 0.02

/** Everything that stands upright: trees and bushes, dead trunks and stumps. */
const standing = [
  ...layout.trees.map(({ species, x, z }) => ({ name: SPECIES[species]!.name as string, x, z })),
  ...layout.wood.flatMap(({ form, nodes }) => (form === 'snag' || form === 'stump' ? [{ name: form as string, x: nodes[0]!.x, z: nodes[0]!.z }] : [])),
]

beforeAll(loadRapier)

describe('ponds', () => {
  it.each(POOLS)('%s: no tree, bush or dead trunk stands in the water', (_, from, to) => {
    const { water } = streamScene(from, to, 12)
    const inWater = standing.filter(({ x, z }) => x > from + 2 && x < to - 2 && water.sim.depthAt(x, z) > DAMP)
    expect(inWater.map(({ name, x, z }) => `${name} at ${x.toFixed(0)}, ${streamDistance(x, z).toFixed(1)} m from the stream`)).toEqual([])
    // The rule that keeps them out knows how high the water stands.
    const middle = (from + to) / 2
    expect(Math.abs(water.sim.surfaceAt(middle, centerZ(middle))! - stillLevel(middle))).toBeLessThan(0.07)
  })

  it('are only where the stream is held back', () => {
    expect(isFlooded(-190, centerZ(-190))).toBe(true)
    // The mound of the lodge rises out of the water, and so does the forest beside the pond. Below the dam the stream runs on.
    expect(isFlooded(LODGE.x, zAt(LODGE.x, LODGE.distance))).toBe(false)
    expect(isFlooded(-190, 13)).toBe(false)
    expect(isFlooded(BEAVER_DAM.x + 6, centerZ(BEAVER_DAM.x + 6))).toBe(false)
    expect(isFlooded(30, centerZ(30))).toBe(false)
  })

  it('still have dead trees on the shore of the beavers', () => {
    const snags = standing.filter(({ name, x, z }) => name === 'snag' && x > -232 && x < BEAVER_DAM.x && Math.abs(streamDistance(x, z)) < 13)
    expect(snags.length).toBeGreaterThan(6)
  })
})
