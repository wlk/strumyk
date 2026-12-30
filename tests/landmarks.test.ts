import { describe, expect, it } from 'vitest'
import { levelDistance } from '../src/core/math'
import { isBetweenWalls } from '../src/world/canyon'
import { HIDE } from '../src/world/feeder'
import { discover, LANDMARKS, type Landmark, type LandmarkKind } from '../src/world/landmarks'
import { createLayout } from '../src/world/layout'
import { START } from '../src/world/places'
import { placeIn } from '../src/world/site'
import { BROOK } from '../src/world/spots/brook'
import { wornAt } from '../src/world/spots/path'
import { limitToRange } from '../src/world/land/range'
import { bedHeight, halfWidth, pondWeight, streamDistance, zAt } from '../src/world/stream'
import { terrainHeight } from '../src/world/terrain'
import { SPECIES } from '../src/world/treeSkeleton'

const layout = createLayout()
const NOBODY: ReadonlySet<string> = new Set()

const woodNear = ({ x, z }: Landmark, within: number) =>
  layout.wood.filter(({ nodes }) => nodes.some((n) => Math.hypot(n.x - x, n.z - z) < within))

/** How much higher a place is than the ground around it, on average, metres. */
const aboveAround = ({ x, z }: Landmark, away: number): number =>
  terrainHeight(x, z) - Array.from({ length: 12 }, (_, n) => (n / 6) * Math.PI).reduce((sum, turn) => sum + terrainHeight(x + Math.cos(turn) * away, z + Math.sin(turn) * away), 0) / 12
/** The highest and the lowest ground around it, metres. */
const rangeAround = ({ x, z }: Landmark, within: number): number => {
  const heights = Array.from({ length: 21 * 21 }, (_, n) => terrainHeight(x + ((n % 21) / 10 - 1) * within, z + (Math.floor(n / 21) / 10 - 1) * within))
  return Math.max(...heights) - Math.min(...heights)
}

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
  peak: (mark) => aboveAround(mark, 16) > 2.5,
  crag: ({ x, z }) => isBetweenWalls(x, z) || layout.boulders.filter((stone) => stone.scale > 3 && Math.hypot(stone.x - x, stone.z - z) < 14).length > 7,
  mound: (mark) => rangeAround(mark, 8) > 1.8,
  gully: ({ x, z }) => Math.max(...[0, 1, 2, 3].map((n) => (n / 4) * Math.PI).map((turn) => Math.min(...[-1, 1].map((side) => terrainHeight(x + Math.cos(turn) * side * 6, z + Math.sin(turn) * side * 6))))) - terrainHeight(x, z) > 1,
  pond: ({ x, z }) => pondWeight(x) > 0.9 && Math.abs(streamDistance(x, z)) < 3,
  // Four posts, and a roof on them.
  feeder: (mark) => woodNear(mark, 1).filter(({ nodes: [foot, ...rest] }) => rest.at(-1)!.y - foot!.y > 2 && levelDistance(foot!, rest.at(-1)!) < 0.1).length === 4
    && layout.feeder.boards.every(({ center }) => levelDistance(center, mark) < 1 && center.y - terrainHeight(mark.x, mark.z) > 1.6),
}

describe('landmarks', () => {
  it('have names and signs of their own', () => {
    expect(new Set(LANDMARKS.map(({ id }) => id)).size).toBe(LANDMARKS.length)
    expect(new Set(LANDMARKS.map(({ name }) => name)).size).toBe(LANDMARKS.length)
  })

  it.each(LANDMARKS.map((mark) => [mark.name, mark] as const))('%s: is really there, and the player can get to it', (_, mark) => {
    expect(PROOF[mark.kind as Exclude<LandmarkKind, 'shovel'>](mark)).toBe(true)
    const nearest = limitToRange(mark.x, mark.z)
    expect(levelDistance(nearest, mark)).toBeLessThan(mark.reach / 2)
  })

  it('are found from the shore of the pond', () => {
    const pond = LANDMARKS.find(({ id }) => id === 'pond')!
    for (const x of [126, 132, 138]) for (const side of [-1, 1]) {
      expect(discover(NOBODY, [pond], x, zAt(x, side * (halfWidth(x) + 1.5))).found, `from ${x}, side ${side}`).toEqual([pond])
    }
  })

  it('are found from the bench in the hide, from where one sees the feeder', () => {
    const feeder = LANDMARKS.find(({ kind }) => kind === 'feeder')!
    expect(feeder.name).toBe('Deer feeder')
    for (const a of [-0.8, 0, 0.8]) expect(discover(NOBODY, LANDMARKS, ...placeIn(HIDE, a, 0.4)).found).toEqual([feeder])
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
