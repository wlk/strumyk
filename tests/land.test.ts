import { describe, expect, it } from 'vitest'
import { isNearCanyon } from '../src/world/canyon'
import { SAND_PIT } from '../src/world/land/forms'
import { landShare } from '../src/world/land/land'
import { MOUNTAIN } from '../src/world/land/mountain'
import { MESH, Net } from '../src/world/land/net'
import { limitToRange, rangeAt } from '../src/world/land/range'
import { LAND_LEVELS, LAND_ROWS, LAND_TILE, makeLandTile } from '../src/world/land/tiles'
import { streamDistance, WORLD, zAt } from '../src/world/stream'
import { terrainHeight, valleyGround } from '../src/world/terrain'
import type { StripPoints } from '../src/world/terrainStrips'
import { TreeIndex } from '../src/world/woods'
import { steps } from './measures'

const finish = <T>(work: Generator<void, T>): T => {
  for (;;) {
    const step = work.next()
    if (step.done) return step.value
  }
}

describe('the land beside the valley', () => {
  it('leaves the ground along the stream as it was, up to the edge of the valley, except at the canyon', () => {
    for (const x of steps(WORLD.playMinX, WORLD.playMaxX, 1.9).filter((at) => !isNearCanyon(at))) for (const distance of steps(-WORLD.valley, WORLD.valley, 1.5)) {
      const z = zAt(x, distance)
      expect(landShare(x, z), `${x}, ${distance} m from the stream`).toBeLessThan(1e-9)
      // Beyond the grid of the water small bumps are lost between the knots of the net.
      expect(Math.abs(terrainHeight(x, z) - valleyGround(x, z)), `${x}, ${distance} m from the stream`).toBeLessThan(0.08)
    }
  })

  it('begins outside of it, on both sides and everywhere', () => {
    for (const x of steps(WORLD.playMinX, WORLD.playMaxX, 5)) for (const side of [-1, 1]) {
      expect(landShare(x, zAt(x, side * 9)), `${x}, side ${side}`).toBe(0)
      expect(landShare(x, side * 36), `${x}, side ${side}`).toBe(1)
    }
  })

  it('has hills and hollows, not one slope: from place to place the ground 30 m from the stream lies at many heights', () => {
    for (const side of [-1, 1]) {
      const heights = steps(WORLD.playMinX, WORLD.playMaxX, 2).map((x) => terrainHeight(x, side * 30) - valleyGround(x, zAt(x, side * 4)))
      expect(Math.max(...heights) - Math.min(...heights), `side ${side}`).toBeGreaterThan(8)
      const turns = heights.slice(2).filter((y, n) => (y - heights[n + 1]!) * (heights[n + 1]! - heights[n]!) < 0).length
      expect(turns, `side ${side}`).toBeGreaterThan(40)
    }
  })

  it('has no holes and no walls, except in the sand pit and in the canyon', () => {
    for (const x of steps(WORLD.playMinX, WORLD.playMaxX, 2.3).filter((at) => !isNearCanyon(at))) for (const z of steps(-42, 42, 0.5)) {
      if (Math.abs(streamDistance(x, z)) < WORLD.valley || (Math.abs(x - 351) < 20 && z > 0)) continue
      const slope = Math.abs(terrainHeight(x, z + 0.5) - terrainHeight(x, z)) / 0.5
      expect(slope, `${x}, ${z}`).toBeLessThan(2.4)
    }
  })
})

describe('the net of triangles', () => {
  const exact = (x: number, z: number): number => Math.sin(x * 1.3) + Math.cos(z * 0.9) * 2

  it('has the same heights before and after they were worked out for a whole part of the land', () => {
    const [lazy, ready] = [new Net(exact), new Net(exact)]
    finish(ready.prepare({ minX: -10, maxX: 10, minZ: 4, maxZ: 20 }))
    for (const x of steps(-9.7, 9.7, 0.37)) for (const z of steps(4.1, 19.9, 0.41)) expect(ready.heightAt(x, z)).toBe(lazy.heightAt(x, z))
  })

  it('goes through its knots and is flat between them', () => {
    const net = new Net(exact)
    expect(net.heightAt(3 * MESH, -7 * MESH)).toBeCloseTo(exact(3 * MESH, -7 * MESH), 6)
    const [a, b] = [net.heightAt(0.05, 0.1), net.heightAt(0.15, 0.2)]
    expect(net.heightAt(0.1, 0.15)).toBeCloseTo((a + b) / 2, 6)
  })
})

describe('the tiles that the land is drawn with', () => {
  const [minX, minZ] = [-16, WORLD.halfZ]
  const nobody = new TreeIndex()
  const tile = (x: number, z: number, mesh: number): StripPoints => finish(makeLandTile(nobody, x, z, mesh))
  const at = ({ position, columns }: StripPoints, row: number, k: number): readonly number[] => [...position.slice((row * columns + k) * 3, (row * columns + k) * 3 + 3)]

  it('cover everything beside the grid of the stream, as far as one can see', () => {
    for (const side of [-1, 1]) {
      const rows = LAND_ROWS.filter(([from]) => from * side > 0).toSorted(([a], [b]) => Math.abs(a) - Math.abs(b))
      expect(Math.min(...rows.flat().map(Math.abs))).toBe(WORLD.halfZ)
      expect(Math.max(...rows.flat().map(Math.abs))).toBeGreaterThanOrEqual(WORLD.farHalfZ)
      expect(rows.length * LAND_TILE).toBeGreaterThanOrEqual(WORLD.farHalfZ - WORLD.halfZ)
    }
  })

  it.each(LAND_LEVELS.map(({ mesh }) => mesh))('with meshes of %s m share their borders, and hang down behind them', (mesh) => {
    const [left, right, further] = [tile(minX, minZ, mesh), tile(minX + LAND_TILE, minZ, mesh), tile(minX, minZ + LAND_TILE, mesh)]
    const last = left.rows - 2
    for (let n = 1; n <= last; n += 3) {
      expect(at(left, last, n)).toEqual(at(right, 1, n))
      expect(at(left, n, last)).toEqual(at(further, n, 1))
      const [[x, y, z], [hemX, hemY, hemZ]] = [at(left, last, n), at(left, last + 1, n)] as unknown as readonly (readonly [number, number, number])[]
      expect([hemX, hemZ]).toEqual([x, z])
      expect(hemY!).toBeLessThan(y! - 0.2)
    }
  })

  it.each([MESH, 1])('with meshes of %s m know the upper edge and the foot of a wall of earth, as the ground along the stream does', (mesh) => {
    const { columns, cover, position } = tile(SAND_PIT.x - LAND_TILE / 2, WORLD.halfZ, mesh)
    // Through the middle of the sand pit, and up the wall behind it.
    const first = (1 + LAND_TILE / 2 / mesh) * columns + 1
    const across = Array.from({ length: columns - 2 }, (_, n) => ({ y: position[(first + n) * 3 + 1]!, z: position[(first + n) * 3 + 2]!, place: cover[(first + n) * 4 + 3]! / 255 }))
    const [foot, ...rest] = across.filter(({ z }) => z > SAND_PIT.z + 3).toSorted((a, b) => a.place - b.place)
    const edge = rest.at(-1)!
    expect(foot!.place).toBeLessThan(0.3)
    expect(edge.place).toBeGreaterThan(0.75)
    expect(edge.y - foot!.y).toBeGreaterThan(4)
    // The floor in front of it is neither, apart from its bumps.
    const floor = across.filter(({ z }) => Math.abs(z - SAND_PIT.z) < 4)
    expect(floor.reduce((sum, { place }) => sum + place / floor.length, 0)).toBeCloseTo(0.5, 1)
  })

  it('stand on the ground that one walks on', () => {
    for (const { mesh } of LAND_LEVELS) {
      const points = tile(minX, minZ, mesh)
      for (let r = 1; r < points.rows - 1; r += 5) for (let k = 1; k < points.columns - 1; k += 3) {
        const [x, y, z] = at(points, r, k) as readonly [number, number, number]
        expect(y).toBeCloseTo(terrainHeight(x, z), 4)
      }
    }
  })
})

describe('the way that somebody can go', () => {
  it('ends in the thickets on both sides, three times as far from the stream as the valley is wide', () => {
    for (const x of steps(WORLD.playMinX, WORLD.playMaxX, 4)) for (const side of [-1, 1]) {
      expect(rangeAt(x, side)).toBeGreaterThan(3 * WORLD.valley)
      expect(limitToRange(x, side * 36)).toEqual({ x, z: side * 36, limited: false })
      expect(limitToRange(x, side * 200)).toEqual({ x, z: side * rangeAt(x, side), limited: true })
    }
  })

  it('leads all around the top of the mountain and far down its back', () => {
    for (const [dx, dz] of [[-26, 0], [26, 0], [0, 38], [18, 30], [-18, 30]] as const) {
      expect(limitToRange(MOUNTAIN.x + dx, MOUNTAIN.z + dz).limited, `${dx}, ${dz}`).toBe(false)
    }
  })

  it('has an edge without corners in which somebody would get caught', () => {
    for (const x of steps(WORLD.playMinX, WORLD.playMaxX - 1, 0.5)) expect(Math.abs(rangeAt(x + 0.5, 1) - rangeAt(x, 1)) / 0.5).toBeLessThan(4)
  })
})
