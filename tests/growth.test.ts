import { describe, expect, it } from 'vitest'
import { createLayout } from '../src/world/layout'
import { localOf, TOWER, type Place } from '../src/world/site'
import { SITE_LEVEL } from '../src/world/terrain'

const { ruins } = createLayout()
const inTower = ({ x, z }: { readonly x: number; readonly z: number }): Place => localOf(TOWER, x, z)
const OUTSIDE = TOWER.inner + TOWER.wall
const reach = (p: Place): number => Math.max(Math.abs(p[0]), Math.abs(p[1]))

describe('ivy', () => {
  const { leaves, vines } = ruins.growth
  const near = leaves.filter(({ position }) => reach(inTower(position)) < OUTSIDE + 0.3)

  it('covers much of the ruins, but the picture can still be drawn', () => {
    expect(leaves.length).toBeGreaterThan(20000)
    expect(leaves.length).toBeLessThan(70000)
    expect(vines.length).toBeGreaterThan(40)
  })

  it('lies on the walls and never inside them', () => {
    const buried = near.filter(({ position, loose }) => {
      const depth = reach(inTower(position))
      return loose === 0 && depth > TOWER.inner + 0.06 && depth < OUTSIDE - 0.02 && position.y < SITE_LEVEL + 2
    })
    // Only the sides of the door and of the slits are left for them there.
    expect(buried.length).toBeLessThan(near.length * 0.02)
  })

  it('grows on all four sides, up to the broken edge', () => {
    for (const [axis, sign] of [[0, -1], [0, 1], [1, -1], [1, 1]] as const) {
      const side = near.filter(({ position }) => inTower(position)[axis]! * sign > OUTSIDE - 0.02)
      expect(side.length).toBeGreaterThan(500)
      expect(Math.max(...side.map(({ position }) => position.y)) - SITE_LEVEL).toBeGreaterThan(2.4)
    }
  })

  it('leaves the door open to walk through', () => {
    const inDoor = leaves.filter(({ position }) => {
      const [a, b] = inTower(position)
      return Math.abs(a - TOWER.door) < 0.4 && b < -TOWER.inner && b > -OUTSIDE - 0.4 && position.y < SITE_LEVEL + 1.5
    })
    expect(inDoor).toEqual([])
  })

  it('hangs down from the edges, where it can sway', () => {
    expect(leaves.filter(({ loose }) => loose > 0.5).length).toBeGreaterThan(200)
  })
})

describe('plants on the masonry', () => {
  it('ferns and grass grow on the broken walls and at their feet', () => {
    const high = ruins.growth.plants.filter(({ position }) => position.y > SITE_LEVEL + 2.2 && reach(inTower(position)) < OUTSIDE)
    expect(high.length).toBeGreaterThan(40)
    expect(new Set(ruins.growth.plants.map(({ kind }) => kind))).toEqual(new Set(['fern', 'grass']))
    expect(ruins.growth.plants.length).toBeGreaterThan(200)
  })

  it('a young tree grows through the hole in the first floor', () => {
    const young = createLayout().trees.filter(({ x, z }) => reach(localOf(TOWER, x, z)) < TOWER.inner)
    expect(young).toHaveLength(1)
    const [a, b] = localOf(TOWER, young[0]!.x, young[0]!.z)
    expect(a).toBeGreaterThan(-1.35)
    expect(a).toBeLessThan(-0.25)
    expect(Math.abs(b)).toBeLessThan(0.8)
  })
})
