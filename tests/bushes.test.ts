import { describe, expect, it } from 'vitest'
import { targetEnvironment, type EnvironmentState } from '../src/config/environment'
import { DEFAULT_SETTINGS, updateSettings, type Season } from '../src/config/settings'
import { length, sub } from '../src/core/math'
import { LeafFall } from '../src/sim/leafFall/leafFall'
import { BUSHES, type BushName } from '../src/world/bushes'
import { landShare } from '../src/world/land/land'
import { MOUNTAIN } from '../src/world/land/mountain'
import { isOnMountain, isOpen } from '../src/world/land/room'
import { createLayout, type TreePlacement } from '../src/world/layout'
import { leavesLeft } from '../src/world/leavesLeft'
import { START } from '../src/world/places'
import { distanceToWalls, onTrail } from '../src/world/site'
import { wornAt } from '../src/world/spots/path'
import { bedHeight, halfWidth, meadowWeight, streamDistance, WORLD, zAt } from '../src/world/stream'
import { terrainHeight, terrainNormal } from '../src/world/terrain'
import { speciesIndex, SPECIES, type Species, type TreeSkeleton } from '../src/world/treeSkeleton'
import { TREE_SHAPES, trunkPieces } from '../src/world/treeShapes'
import { TreeIndex } from '../src/world/woods'

const SEASONS = ['spring', 'summer', 'autumn', 'lateAutumn', 'winter'] as const
const NAMES = Object.keys(BUSHES) as readonly BushName[]
const speciesOf = (name: string): Species => SPECIES[speciesIndex(name)]!
const shapeOf = (name: string): TreeSkeleton => TREE_SHAPES[speciesIndex(name)]![0]!
const mean = (values: readonly number[]): number => values.reduce((sum, value) => sum + value, 0) / values.length
const inSeason = (season: Season): EnvironmentState => targetEnvironment(updateSettings(DEFAULT_SETTINGS, { season, weather: 'overcast' }))

/** How high and how wide the wood of a plant is, metres. */
const sizeOf = (name: string): { readonly height: number; readonly width: number } => {
  const nodes = shapeOf(name).branches.flatMap((branch) => branch.nodes)
  const extent = (of: (node: { readonly x: number; readonly z: number }) => number): number => Math.max(...nodes.map(of)) - Math.min(...nodes.map(of))
  return { height: Math.max(...nodes.map(({ y }) => y)), width: mean([extent(({ x }) => x), extent(({ z }) => z)]) }
}

describe('five kinds of bushes differ at a glance', () => {
  it('bramble is a low mound of canes that bend down to the ground', () => {
    const { height, width } = sizeOf('bramble')
    expect(height).toBeLessThan(1.1)
    expect(width).toBeGreaterThan(height * 2)
    const hangs = shapeOf('bramble').stems.map((cane) => cane.at(-1)!.y / Math.max(...cane.map(({ y }) => y)))
    expect(mean(hangs)).toBeLessThan(0.65)
    expect(Math.max(...hangs)).toBeLessThan(0.95)
    for (const cane of shapeOf('bramble').stems) expect(Math.min(...cane.slice(1).map(({ y }) => y))).toBeGreaterThan(0)
  })

  it('juniper is a column', () => {
    const { height, width } = sizeOf('juniper')
    expect(height).toBeGreaterThan(1.8)
    expect(width).toBeLessThan(height * 0.5)
  })

  it('dogwood is a broom of thin upright rods', () => {
    const { stems } = shapeOf('dogwood')
    expect(stems.length).toBeGreaterThanOrEqual(10)
    expect(Math.max(...stems.flat().map(({ r }) => r))).toBeLessThan(0.011)
    for (const rod of stems) expect((rod.at(-1)!.y - rod[0]!.y) / length(sub(rod.at(-1)!, rod[0]!))).toBeGreaterThan(0.85)
    expect(sizeOf('dogwood').height).toBeLessThan(2.4)
  })

  it('elder has a few long shoots that hang over', () => {
    const { stems } = shapeOf('elder')
    expect(stems.length).toBeLessThanOrEqual(7)
    const leanAt = (stem: TreeSkeleton['stems'][number], n: number): number => {
      const way = sub(stem.at(n)!, stem.at(n - 1)!)
      return Math.acos(way.y / length(way))
    }
    expect(mean(stems.map((stem) => leanAt(stem, -1) - leanAt(stem, 1)))).toBeGreaterThan(0.3)
    expect(sizeOf('elder').height).toBeGreaterThan(2.4)
  })

  it('hawthorn is as wide as high and has twigs down to the knees', () => {
    const { height, width } = sizeOf('hawthorn')
    expect(width / height).toBeGreaterThan(0.75)
    expect(width / height).toBeLessThan(1.5)
    const { tips } = shapeOf('hawthorn')
    expect(tips.filter(({ position }) => position.y < 1).length).toBeGreaterThan(tips.length * 0.08)
  })

  it('people walk through canes and rods, and around the others', () => {
    const placed = (name: string): TreePlacement => ({ id: 0, species: speciesIndex(name), shape: 0, x: 0, y: 0, z: 0, yaw: 0, scale: 1.2, leanX: 0, leanZ: 0 })
    for (const name of ['bramble', 'dogwood']) expect(trunkPieces(placed(name)), name).toEqual([])
    for (const name of ['elder', 'hawthorn', 'juniper']) expect(trunkPieces(placed(name)).length, name).toBeGreaterThan(2)
  })
})

describe('leaves of bushes', () => {
  it('stay on evergreens the whole year, on brambles in part, and fall from the others', () => {
    const left = (name: string): readonly number[] => SEASONS.map((season) => leavesLeft(speciesOf(name), inSeason(season)))
    expect(left('juniper')).toEqual([1, 1, 1, 1, 1])
    expect(Math.min(...left('bramble'))).toBeGreaterThan(0.2)
    expect(left('bramble').at(-1)).toBeLessThan(left('bramble')[1]!)
    for (const name of ['elder', 'hawthorn', 'dogwood']) expect(left(name).at(-1), name).toBe(0)
  })

  it('are those of the season on all other trees', () => {
    for (const season of SEASONS) {
      const env = inSeason(season)
      expect(leavesLeft(speciesOf('oak'), env)).toBe(env.foliage)
      expect(leavesLeft(speciesOf('hazel'), env)).toBe(env.understorey)
    }
  })

  it('do not rain down from evergreens in autumn', () => {
    const fallenFrom = (name: string): number => {
      const tree: TreePlacement = { id: 0, species: speciesIndex(name), shape: 0, x: 2, y: 0, z: 0, yaw: 0, scale: 1, leanX: 0, leanZ: 0 }
      const fall = new LeafFall(new TreeIndex([tree]), { bedAt: () => 0, solidBelow: () => null, surfaceAt: () => null, velocityAt: () => ({ x: 0, z: 0 }) }, { most: 500, share: 1 })
      for (let t = 0; t < 40; t += 1 / 60) fall.update(1 / 60, { x: 0, z: 0 }, inSeason('autumn'))
      return fall.fallen
    }
    expect(fallenFrom('juniper')).toBe(0)
    expect(fallenFrom('elder')).toBeGreaterThan(0)
  })
})

const layout = createLayout()
const isBush = ({ species }: TreePlacement): boolean => SPECIES[species]!.name in BUSHES
const bushes = layout.trees.filter(isBush)
const nameOf = ({ species }: TreePlacement): BushName => SPECIES[species]!.name as BushName
const of = (name: BushName): readonly TreePlacement[] => bushes.filter((bush) => nameOf(bush) === name)
const between = (a: { readonly x: number; readonly z: number }, b: { readonly x: number; readonly z: number }): number => Math.hypot(a.x - b.x, a.z - b.z)
const sizeOfFoot = ({ species, scale }: TreePlacement): number => (SPECIES[species]!.footprint + SPECIES[species]!.radius) * scale

describe('where bushes grow', () => {
  it('comes last in the list, so that all other trees keep their numbers', () => {
    const first = layout.trees.findIndex(isBush)
    expect(layout.trees.slice(first).every(isBush)).toBe(true)
    layout.trees.forEach(({ id }, n) => expect(id).toBe(n))
  })

  it('is everywhere a little, and nowhere much', () => {
    expect(bushes.length).toBeGreaterThan(300)
    expect(bushes.length).toBeLessThan(layout.trees.length * 0.25)
    for (const name of NAMES) expect(of(name).length, name).toBeGreaterThan(20)
    const index = new TreeIndex(bushes)
    for (let x = WORLD.playMinX; x < WORLD.playMaxX; x += 5) for (const distance of [-9, 0, 9]) {
      const here = { x, z: zAt(x, distance) }
      expect(index.between(x - 8, x + 8).filter((bush) => between(bush, here) < 8).length, `around ${x}, ${distance}`).toBeLessThan(14)
    }
  })

  it('is in groups, not in an even sprinkle', () => {
    const company = bushes.filter((bush) => bushes.some((other) => other !== bush && other.species === bush.species && between(other, bush) < 3.2))
    expect(company.length).toBeGreaterThan(bushes.length * 0.6)
  })

  it('leaves room to trunks, stones, wood and loose things', () => {
    const others = new TreeIndex(layout.trees.filter((tree) => !isBush(tree)))
    for (const bush of bushes) {
      const [size, where] = [sizeOfFoot(bush), `${nameOf(bush)} at ${bush.x.toFixed(1)}, ${bush.z.toFixed(1)}`]
      for (const tree of others.between(bush.x - 3, bush.x + 3)) expect(between(tree, bush), `${where} beside a trunk`).toBeGreaterThan(size + sizeOfFoot(tree))
      for (const boulder of layout.boulders) if (Math.abs(boulder.x - bush.x) < 3) expect(between(boulder, bush), `${where} in a boulder`).toBeGreaterThan(boulder.scale * 0.1 + size * 0.5)
      for (const item of layout.items) if (Math.abs(item.x - bush.x) < 3) expect(between(item, bush), `${where} on a ${item.kind}`).toBeGreaterThan(size + 0.1)
    }
  })

  it('keeps out of the water, off the paths and away from the tower', () => {
    for (const { x, z } of bushes) {
      expect(Math.abs(streamDistance(x, z)), `in the water at ${x}`).toBeGreaterThan(halfWidth(x) + 0.3)
      expect(Math.max(wornAt(x, z), onTrail(x, z)), `on a path at ${x}, ${z}`).toBeLessThan(0.3)
      expect(distanceToWalls(x, z)).toBeGreaterThan(5)
      expect(terrainNormal(x, z)[1], `on a wall at ${x}, ${z}`).toBeGreaterThan(0.7)
    }
  })

  it('is on the hills too, and all over the mountain, but not where one climbs, looks and lets things roll', () => {
    const onHills = bushes.filter(({ x, z }) => landShare(x, z) > 0 && !isOnMountain(x, z))
    expect(onHills.length).toBeGreaterThan(150)
    const onMountain = bushes.filter(({ x, z }) => isOnMountain(x, z))
    for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
      expect(onMountain.filter(({ x, z }) => (x - MOUNTAIN.x) * dx > 0 && (z - MOUNTAIN.z) * dz > 0).length, `toward ${dx}, ${dz}`).toBeGreaterThan(6)
    }
    expect(bushes.filter(({ x, z }) => isOpen(x, z, 0))).toEqual([])
  })

  it('leaves the views of the first photos as they are', () => {
    const start = { x: START.x, z: zAt(START.x, START.distance) }
    expect(Math.min(...bushes.map((bush) => between(bush, start)))).toBeGreaterThan(8)
    expect(bushes.filter(({ x, z }) => ((x > 8 && x < 26) || (x > 58 && x < 76)) && Math.abs(streamDistance(x, z)) < 7)).toEqual([])
  })

  it('stands on the ground, also on a slope', () => {
    for (const { x, y, z } of bushes) expect(Math.abs(y - terrainHeight(x, z))).toBeLessThan(0.35)
  })

  it('suits each kind', () => {
    const fromWater = (name: BushName): number => mean(of(name).map(({ x, z }) => Math.abs(streamDistance(x, z)) - halfWidth(x)))
    const height = (name: BushName): number => mean(of(name).map(({ x, y }) => y - bedHeight(x)))
    expect(fromWater('dogwood')).toBeLessThan(fromWater('juniper') * 0.6)
    expect(height('elder')).toBeLessThan(height('juniper'))
    expect(height('dogwood')).toBeLessThan(height('hawthorn'))
    expect(mean(of('bramble').map(({ x }) => meadowWeight(x)))).toBeLessThan(0.6)
  })

  it('leaves a way along both banks', () => {
    const solid = new TreeIndex(bushes.filter((bush) => trunkPieces(bush).length > 0))
    for (let x = WORLD.playMinX; x < WORLD.playMaxX; x += 1) for (const side of [-1, 1]) {
      const near = solid.between(x - 1, x + 1)
      const free = Array.from({ length: 22 }, (_, n) => ({ x, z: zAt(x, side * (halfWidth(x) + 0.6 + n * 0.4)) }))
        .filter((place) => near.every((bush) => between(bush, place) > sizeOfFoot(bush) + 0.35))
      expect(free.length, `at ${x} on side ${side}`).toBeGreaterThan(11)
    }
  })
})
