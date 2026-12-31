import { beforeAll, describe, expect, it } from 'vitest'
import { clamp01 } from '../src/core/math'
import { createRandom } from '../src/core/random'
import { applyWater, type WaterField } from '../src/physics/buoyancy'
import { loadRapier, PhysicsWorld, solidOf, STEP } from '../src/physics/physicsWorld'
import { rasterizeSolids } from '../src/sim/rasterize'
import { ITEM_SHAPES } from '../src/world/itemShapes'
import { LOG_SIZES, OLD_SHAPES, SAWN, VARIANTS, type ItemKind } from '../src/world/kinds'
import { createLayout, type ItemSpawn } from '../src/world/layout'
import { scatterItems, slopeAt } from '../src/world/looseItems'
import { distanceToWalls } from '../src/world/site'
import { createSpots } from '../src/world/spots'
import { halfWidth, streamDistance, WORLD } from '../src/world/stream'
import { GREW_AROUND } from '../src/world/structures'
import { terrainHeight } from '../src/world/terrain'
import { crossings } from '../src/world/deadwood'
import { plantTrees } from '../src/world/woods'

const LEVEL = { x: 0, y: 0, z: 0, w: 1 }
const layout = createLayout(7)
const FINDS = ['bark', 'fungus', 'moss'] as const
const isFind = (kind: ItemKind): boolean => FINDS.some((find) => find === kind)

beforeAll(loadRapier)

describe('finds', () => {
  it('lie at both locations, within reach', () => {
    for (const [from, to] of [[2, 40], [52, 92]] as const) for (const kind of FINDS) {
      const near = layout.items.filter((i) => i.kind === kind && i.x > from && i.x < to && Math.abs(streamDistance(i.x, i.z)) < WORLD.valley)
      expect(near.length, `${kind} between ${from} and ${to}`).toBeGreaterThanOrEqual(2)
    }
  })

  it('come from old wood: a trunk or a tree is close to each of them', () => {
    const logs = layout.wood.filter(({ solid }) => solid).flatMap(({ nodes }) => nodes.slice(1).map((to, n) => [nodes[n]!, to] as const))
    for (const { kind, x, z } of layout.items.filter((item) => isFind(item.kind))) {
      const wood = Math.min(...logs.map(([from, to]) => {
        const [dx, dz] = [to.x - from.x, to.z - from.z]
        const t = clamp01(((x - from.x) * dx + (z - from.z) * dz) / (dx * dx + dz * dz || 1))
        return Math.hypot(from.x + dx * t - x, from.z + dz * t - z)
      }), ...layout.trees.map((tree) => Math.hypot(tree.x - x, tree.z - z)))
      expect(wood, `${kind} at ${x.toFixed(1)}, ${z.toFixed(1)}`).toBeLessThan(1.5)
    }
  })

  // The land beside the valley begins under some of them, so it may be a little steeper than where they were put.
  it('lie where they stay: on level ground, and not on top of other things', () => {
    const others = layout.items.filter(({ kind }) => !isFind(kind))
    for (const { kind, x, z } of layout.items.filter((item) => isFind(item.kind))) {
      expect(slopeAt(terrainHeight, x, z), `${kind} at ${x.toFixed(1)}, ${z.toFixed(1)}`).toBeLessThan(0.35)
      expect(Math.min(...others.map((other) => Math.hypot(other.x - x, other.z - z))), `${kind} at ${x.toFixed(1)}, ${z.toFixed(1)}`).toBeGreaterThan(0.35)
    }
  })

  it('never stand in the walls of the tower', () => {
    for (const { x, z } of layout.items.filter(({ kind }) => isFind(kind))) expect(distanceToWalls(x, z)).toBeGreaterThan(0.4)
  })

  it('begin on dry land: the stream would have taken them long ago', () => {
    for (const { x, z } of layout.items.filter(({ kind }) => isFind(kind))) expect(Math.abs(streamDistance(x, z))).toBeGreaterThan(halfWidth(x))
  })

  it('come with new shapes of old things, but only on level and dry ground: elsewhere old things hold each other', () => {
    const others = layout.items.filter(({ kind }) => !isFind(kind))
    const isNew = ({ kind, variant }: ItemSpawn): boolean => variant >= OLD_SHAPES[kind]
    for (const kind of ['rock', 'stick', 'log'] as const) expect(others.filter((item) => item.kind === kind && isNew(item)).length, kind).toBeGreaterThan(5)
    for (const { x, z } of others.filter(isNew)) {
      expect(slopeAt(terrainHeight, x, z)).toBeLessThan(0.3)
      expect(Math.abs(streamDistance(x, z))).toBeGreaterThan(halfWidth(x))
    }
  })

  it('do not change the logs of the photos: none is sawn, and the one up the slope of location 2 is a trunk', () => {
    const placed = layout.items.slice(0, 10)
    for (const { kind, variant } of placed) expect([kind, SAWN.has(variant), variant < OLD_SHAPES.log]).toEqual(['log', false, true])
    expect(LOG_SIZES[placed[6]!.variant]![1]).toBeGreaterThan(0.15)
  })

  it('keep out of the places of the photos, their ways and their open ground', () => {
    const { isTaken } = createSpots()
    for (const { kind, x, z } of layout.items.filter((item) => isFind(item.kind))) expect(isTaken(x, z, 0.4), `${kind} at ${x.toFixed(1)}, ${z.toFixed(1)}`).toBe(false)
  })

  it('leave everything else as it was', () => {
    const others = scatterItems(plantTrees(7, crossings(GREW_AROUND)), createRandom(7 + 3))
    const same = ({ id, kind, variant, scale }: ItemSpawn) => ({ id, kind, variant, scale })
    expect(layout.items.slice(0, others.length).map(same)).toEqual(others.map(same))
    // The finds come next, and last what lies on the land beside the valley.
    const added = layout.items.slice(others.length)
    const aside = added.findIndex(({ kind }) => !isFind(kind))
    expect(aside).toBeGreaterThan(100)
    for (const { x, z } of added.slice(aside)) expect(Math.abs(z), `${x}, ${z}`).toBeGreaterThan(WORLD.valley)
    layout.items.forEach(({ id }, n) => expect(id).toBe(n))
  })
})

describe('shapes of loose things', () => {
  it.each(Object.entries(VARIANTS) as [ItemKind, number][])('%s: every variant has a shape of its own that can be drawn', (kind, count) => {
    expect(ITEM_SHAPES[kind].length).toBeGreaterThanOrEqual(count)
    expect(new Set(ITEM_SHAPES[kind].map((shape) => JSON.stringify(shape.kind === 'rock' ? shape.radii : shape.limbs))).size).toBe(ITEM_SHAPES[kind].length)
    for (const shape of ITEM_SHAPES[kind]) {
      const sizes = shape.kind === 'rock' ? Object.values(shape.radii) : shape.limbs.flat().map(({ r }) => r)
      for (const size of sizes) expect(size).toBeGreaterThan(0)
    }
  })

  it('among the rocks are flat ones for a wall and round ones that roll', () => {
    const flatness = ITEM_SHAPES.rock.slice(0, VARIANTS.rock).map((shape) => (shape.kind === 'rock' ? shape.radii.y / Math.max(shape.radii.x, shape.radii.z) : NaN))
    expect(Math.min(...flatness)).toBeLessThan(0.45)
    expect(Math.max(...flatness)).toBeGreaterThan(0.75)
  })
})

describe('finds in the water', () => {
  const pool: WaterField = { surfaceAt: () => 0.6, velocityAt: () => ({ x: 0.5, z: 0 }) }
  const heightAfter = (kind: ItemKind, variant: number): number => {
    const world = new PhysicsWorld()
    world.addGround(() => 0, { minX: -10, maxX: 20, minZ: -10, maxZ: 10 }, 0.5)
    const item = world.addItem({ id: 1, kind, variant, scale: 1 }, { x: 0, y: 0.8, z: 0 }, LEVEL)
    for (let t = 0; t < 5; t += STEP) {
      applyWater(world.items.values(), pool, STEP)
      world.step()
    }
    return item.body.translation().y
  }

  it.each(FINDS.flatMap((kind) => Array.from({ length: VARIANTS[kind] }, (_, variant) => [kind, variant] as const)))('%s %i floats', (kind, variant) => {
    expect(heightAfter(kind, variant)).toBeGreaterThan(0.45)
  })

  it.each(FINDS)('%s that is pressed into the bed holds water back', (kind) => {
    const world = new PhysicsWorld()
    const item = world.addItem({ id: 1, kind, variant: 0, scale: 1 }, { x: 0, y: 0.05, z: 0 }, LEVEL)
    const [cell, side] = [0.05, 20]
    let blocked = 0
    rasterizeSolids([solidOf(item)], { minX: -0.5, minZ: -0.5, cell, nx: side, nz: side, bed: new Float32Array(side * side) }, () => { blocked++ })
    expect(blocked).toBeGreaterThan(8)
  })

  it.each([6, 7, 8, 9])('rock %i sinks', (variant) => { expect(heightAfter('rock', variant)).toBeLessThan(0.2) })
})
