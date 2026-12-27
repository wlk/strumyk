import { describe, expect, it } from 'vitest'
import { discover, LANDMARKS, type Landmark, type LandmarkKind } from '../src/world/landmarks'
import { createLayout } from '../src/world/layout'
import { START } from '../src/world/places'
import { BROOK } from '../src/world/spots/brook'
import { wornAt } from '../src/world/spots/path'
import { bedHeight, halfWidth, limitToCorridor, pondWeight, streamDistance, zAt } from '../src/world/stream'
import { SPECIES } from '../src/world/treeSkeleton'

const layout = createLayout()
const NOBODY: ReadonlySet<string> = new Set()

const woodNear = ({ x, z }: Landmark, within: number) =>
  layout.wood.filter(({ nodes }) => nodes.some((n) => Math.hypot(n.x - x, n.z - z) < within))

/** What has to be in the forest where the map shows a sign. */
const PROOF: Readonly<Record<Exclude<LandmarkKind, 'shovel'>, (mark: Landmark) => boolean>> = {
  falls: ({ x }) => bedHeight(x - 0.6) - bedHeight(x + 0.4) > 0.15,
  trunk: (mark) => woodNear(mark, 1.5).some(({ nodes, solid }) => solid && nodes.some(({ r }) => r > 0.12)),
  roots: (mark) => woodNear(mark, 2).filter(({ solid }) => !solid).length > 8,
  tangle: (mark) => woodNear(mark, 3).filter(({ solid }) => !solid).length > 8,
  tree: ({ x, z }) => layout.trees.filter((t) => /oak|beech/i.test(SPECIES[t.species]!.name) && Math.hypot(t.x - x, t.z - z) < 4).length > 1,
  path: ({ x, z }) => wornAt(x, z) > 0.6,
  brook: ({ x, z }) => Math.min(...BROOK.map((p) => Math.hypot(p.x - x, p.z - z))) < 1,
  shelter: (mark) => woodNear(mark, 2).filter(({ nodes }) => nodes.length === 4 && nodes.at(-1)!.y - nodes[0]!.y > 1.2).length > 15,
  pile: (mark) => woodNear(mark, 2).filter(({ solid, nodes }) => solid && nodes[0]!.r > 0.045).length > 12,
  pond: ({ x, z }) => pondWeight(x) > 0.9 && Math.abs(streamDistance(x, z)) < 3,
}

describe('landmarks', () => {
  it('have names and signs of their own', () => {
    expect(new Set(LANDMARKS.map(({ id }) => id)).size).toBe(LANDMARKS.length)
    expect(new Set(LANDMARKS.map(({ name }) => name)).size).toBe(LANDMARKS.length)
  })

  it.each(LANDMARKS.map((mark) => [mark.name, mark] as const))('%s: is really there, and the player can get to it', (_, mark) => {
    expect(PROOF[mark.kind as Exclude<LandmarkKind, 'shovel'>](mark)).toBe(true)
    const nearest = limitToCorridor(mark.x, mark.z)
    expect(Math.hypot(nearest.x - mark.x, nearest.z - mark.z)).toBeLessThan(mark.reach / 2)
  })

  it('are found from the shore of the pond', () => {
    const pond = LANDMARKS.find(({ id }) => id === 'pond')!
    for (const x of [126, 132, 138]) for (const side of [-1, 1]) {
      expect(discover(NOBODY, [pond], x, zAt(x, side * (halfWidth(x) + 1.5))).found, `from ${x}, side ${side}`).toEqual([pond])
    }
  })

  it('are all still to be found when the walk begins', () => {
    expect(discover(NOBODY, LANDMARKS, START.x, zAt(START.x, START.distance)).found).toEqual([])
  })
})

describe('discovering', () => {
  const [first, second] = [LANDMARKS[0]!, LANDMARKS[1]!]

  it('happens within reach, once', () => {
    const near = discover(NOBODY, LANDMARKS, first.x + first.reach - 0.1, first.z)
    expect(near.found).toEqual([first])
    expect([...near.known]).toEqual([first.id])
    expect(discover(near.known, LANDMARKS, first.x, first.z)).toEqual({ known: near.known, found: [] })
    expect(discover(NOBODY, LANDMARKS, first.x - first.reach - 0.1, first.z).found).toEqual([])
  })

  it('leaves what was known before untouched', () => {
    const { known } = discover(NOBODY, LANDMARKS, first.x, first.z)
    const later = discover(known, LANDMARKS, second.x, second.z)
    expect([...later.known]).toEqual([first.id, second.id])
    expect([...known]).toEqual([first.id])
    expect(NOBODY.size).toBe(0)
  })
})
