import { beforeAll, describe, expect, it } from 'vitest'
import { loadRapier } from '../src/physics/physicsWorld'
import { CANYON, intoRock, isBetweenWalls, isOnCliff, sideOf, wallHeight, wallRun, zInRock } from '../src/world/canyon'
import { fallenBlocks } from '../src/world/fallenBlocks'
import { Ground } from '../src/world/ground'
import { SIZE } from '../src/world/aside'
import { createLayout } from '../src/world/layout'
import { litterDepth } from '../src/world/litter'
import { placeAt } from '../src/world/places'
import { halfWidth, streamDistance, zAt } from '../src/world/stream'
import { terrainHeight, valleyGround } from '../src/world/terrain'
import { SPECIES } from '../src/world/treeSkeleton'
import { TreeIndex } from '../src/world/woods'
import { streamScene } from './streamScene'

const steps = (from: number, to: number, by: number): readonly number[] => Array.from({ length: Math.floor((to - from) / by) + 1 }, (_, n) => from + n * by)
const SIDES = [-1, 1] as const
/** Where both walls stand in their full height. */
const INNER = steps(CANYON.from + 15, CANYON.to - 15, 0.5)
/** The foot of a wall, as z. */
const footAt = (x: number, side: number): number => zInRock(x, side, 0)
const near = <T extends { readonly x: number }>(things: readonly T[]): readonly T[] => things.filter(({ x }) => x > CANYON.from - 12 && x < CANYON.to + 12)

describe('the canyon', () => {
  it('lies between two walls of rock, each three to six times as high as a person', () => {
    const heights = SIDES.map((side) => INNER.map((x) => wallHeight(x, side)))
    for (const all of heights) {
      expect(Math.min(...all)).toBeGreaterThan(5.5)
      expect(Math.max(...all)).toBeGreaterThan(9)
      expect(Math.max(...all)).toBeLessThan(13)
      // No wall is as even as if somebody had built it.
      expect(Math.max(...all) - Math.min(...all)).toBeGreaterThan(1.5)
    }
  })

  it('has walls, not slopes: from the foot to the edge they lean back less than half of their height', () => {
    for (const side of SIDES) for (const x of INNER) {
      const [foot, edge] = [terrainHeight(x, footAt(x, side)), terrainHeight(x, zInRock(x, side, wallRun(x, side)))]
      expect(edge - foot, `${x}, side ${side}`).toBeGreaterThan(5)
      expect(wallRun(x, side) / (edge - foot), `${x}, side ${side}`).toBeLessThan(0.6)
    }
  })

  it('is far wider at the bottom than the stream, with room to walk between the water and both walls', () => {
    for (const x of INNER) {
      const [left, right] = SIDES.map((side) => streamDistance(x, footAt(x, side))) as [number, number]
      expect(right - left, `${x}`).toBeGreaterThan(8)
      expect(right - left, `${x}`).toBeGreaterThan(halfWidth(x) * 2 * 5)
      expect(Math.min(right, -left) - halfWidth(x), `${x}`).toBeGreaterThan(1.3)
    }
  })

  it('has the stream swing from one side to the other, not run along the middle', () => {
    const asides = INNER.map((x) => (streamDistance(x, footAt(x, 1)) + streamDistance(x, footAt(x, -1))) / 2)
    expect(Math.max(...asides)).toBeGreaterThan(1.2)
    expect(Math.min(...asides)).toBeLessThan(-1.2)
  })

  it('leaves the floor as the valley was', () => {
    for (const x of INNER) for (const share of [0.1, 0.35, 0.6, 0.9]) {
      const z = footAt(x, -1) + (footAt(x, 1) - footAt(x, -1)) * share
      if (intoRock(x, z) < -0.2) expect(terrainHeight(x, z), `${x}, ${z}`).toBeCloseTo(valleyGround(x, z), 6)
    }
  })

  it('has a name of its own', () => {
    expect(placeAt((CANYON.from + CANYON.to) / 2)).toBe('canyon')
    expect(placeAt(CANYON.from - 15)).toBe('brook')
    expect(placeAt(CANYON.to + 15)).toBe('cascades')
  })

  it('takes no shovel at its walls, but does in the middle of the floor', () => {
    const ground = new Ground({ minX: CANYON.from, maxX: CANYON.to })
    for (const x of INNER) {
      for (const side of SIDES) for (const into of [-0.2, 0.5, 1.5]) expect(ground.canChange(x, zInRock(x, side, into)), `${x}, side ${side}, ${into} m into the rock`).toBe(false)
      expect(ground.canChange(x, zAt(x, 0)), `${x}`).toBe(true)
    }
  })
})

describe('what grows and lies in the canyon', () => {
  const layout = createLayout()

  it('does not hang on the walls', () => {
    for (const { id, x, z, species, scale } of near(layout.trees)) expect(isOnCliff(x, z, SPECIES[species]!.radius * scale), `tree ${id} at ${x}, ${z}`).toBe(false)
    for (const { x, z } of near(layout.boulders)) expect(isOnCliff(x, z, 0), `boulder at ${x}, ${z}`).toBe(false)
    for (const { id, kind, x, z } of near(layout.items)) expect(isOnCliff(x, z, SIZE[kind]), `${kind} ${id} at ${x}, ${z}`).toBe(false)
    for (const { nodes } of layout.wood) for (const { x, z } of near(nodes)) expect(isOnCliff(x, z, 0), `wood at ${x}, ${z}`).toBe(false)
    for (const side of SIDES) for (const x of INNER) expect(litterDepth(x, zInRock(x, side, 0.6)), `leaves at ${x}`).toBe(0)
  })

  it('leaves the sight of the rock open: fewer trees than above, but some', () => {
    const between = near(layout.trees).filter(({ x, z }) => isBetweenWalls(x, z))
    expect(between.length).toBeGreaterThan(5)
    expect(between.length).toBeLessThan(32)
  })

  it('has blocks at the foot of its walls that once were part of them, small and large, and none in the water', () => {
    const blocks = near(layout.boulders).filter(({ x, z }) => isBetweenWalls(x, z) && intoRock(x, z) > -3)
    expect(blocks.length).toBeGreaterThan(20)
    expect(Math.max(...blocks.map(({ scale }) => scale))).toBeGreaterThan(6)
    expect(Math.min(...blocks.map(({ scale }) => scale))).toBeLessThan(2.5)
  })

  it('has no block, small ones beside large ones included, where something else lies or the wall is low', () => {
    // Every other metre something lies there.
    const isTaken = (x: number, _z: number, size: number): boolean => Math.floor(x - size) % 2 === 0 || Math.floor(x + size) % 2 === 0
    const blocks = fallenBlocks(new TreeIndex([]), isTaken)
    expect(blocks.length).toBeGreaterThan(10)
    for (const { x, z, scale } of blocks) {
      expect(isTaken(x, z, scale * 0.13), `block at ${x}`).toBe(false)
      expect(wallHeight(x, sideOf(x, z)), `wall at ${x}`).toBeGreaterThan(2.4)
    }
  })
})

describe('the stream in the canyon', () => {
  beforeAll(loadRapier)

  it('keeps to its bed: most of the floor stays dry', () => {
    const { water } = streamScene(CANYON.from + 8, CANYON.to - 8, 25)
    for (const x of INNER.filter((_, n) => n % 8 === 0)) {
      const [left, right] = SIDES.map((side) => footAt(x, side)) as [number, number]
      const places = steps(left, right, 0.1)
      const wet = places.filter((z) => (water.sim.depthAt(x, z) ?? 0) > 0.01).length / places.length
      expect(wet, `share of the floor that is wet at ${x}`).toBeGreaterThan(0.03)
      expect(wet, `share of the floor that is wet at ${x}`).toBeLessThan(0.3)
    }
  }, 60_000)
})
