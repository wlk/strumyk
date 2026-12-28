import { describe, expect, it } from 'vitest'
import { LEAVES_BELOW, LITTER_OF, litterBelow } from '../src/world/litterKinds'
import { speciesIndex, SPECIES } from '../src/world/treeSkeleton'
import type { TreePlacement } from '../src/world/layout'
import { TreeIndex } from '../src/world/woods'

const tree = (id: number, name: string, x: number, z: number): TreePlacement => ({ id, species: speciesIndex(name), shape: 0, x, y: 0, z, yaw: 0, scale: 1, leanX: 0, leanZ: 0 })
const USUAL = 0.4

describe('the leaves that lie below a tree', () => {
  const woods = new TreeIndex([tree(0, 'oak', 10, 0), tree(1, 'hornbeam', 25, 0), tree(2, 'sapling', 40, 0)])
  const at = litterBelow(woods, 0, 50)

  it('are mostly its own', () => {
    expect(at(10.5, 0.4, USUAL)).toBeGreaterThan(0.75)
    expect(at(25.5, 0.4, USUAL)).toBeLessThan(0.2)
  })

  it('are the usual ones where no crown is above, and below young trees', () => {
    expect(at(17.5, 40, USUAL)).toBe(USUAL)
    expect(at(40, 0, USUAL)).toBeCloseTo(USUAL, 2)
  })

  it('change slowly from tree to tree', () => {
    for (let x = 1; x < 49; x += 0.1) expect(Math.abs(at(x, 0.3, USUAL) - at(x + 0.1, 0.3, USUAL))).toBeLessThan(0.06)
  })

  it('are the same on both sides of a border', () => {
    const [left, right] = [litterBelow(woods, 0, 12), litterBelow(woods, 12, 24)]
    for (let z = -9; z < 9; z += 0.7) expect(left(12, z, USUAL)).toBe(right(12, z, USUAL))
  })

  it('are known for every tall tree, and for no species that does not exist', () => {
    const names = SPECIES.map(({ name }) => name)
    expect(Object.keys(LEAVES_BELOW).filter((name) => !names.includes(name))).toEqual([])
    expect(SPECIES.filter(({ name, height, understorey }) => !understorey && height > 12 && !(name in LEAVES_BELOW)).map(({ name }) => name)).toEqual([])
  })

  it('follow the order in which the pictures of the litter blend', () => {
    expect(Object.values(LITTER_OF)).toEqual(Object.values(LITTER_OF).toSorted((a, b) => a - b))
  })
})
