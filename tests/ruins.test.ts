import { describe, expect, it } from 'vitest'
import { levelDistance, rotate, sub, vec3, type Vec3 } from '../src/core/math'
import { daylightAt } from '../src/world/daylight'
import { createLayout } from '../src/world/layout'
import type { Block } from '../src/world/ruins/blocks'
import { localOf, onTrail, placeIn, TOWER, type Place } from '../src/world/site'
import { bedHeight, centerZ, halfWidth, pondWeight, streamDistance, zAt } from '../src/world/stream'
import { limitToRange } from '../src/world/land/range'
import { SITE_LEVEL, terrainHeight, terrainMasks } from '../src/world/terrain'
import { SPECIES } from '../src/world/treeSkeleton'
import { thicket, wallsFacing } from './sightLines'

const layout = createLayout()
const { ruins } = layout
const inTower = (a: number, b: number): readonly [number, number] => placeIn(TOWER, a, b)

describe('the place of the ruins', () => {
  it('turns places back and forth', () => {
    const [a, b] = localOf(TOWER, ...inTower(1.3, -2.1))
    expect([a, b]).toEqual([expect.closeTo(1.3, 9), expect.closeTo(-2.1, 9)])
  })

  it('is set back from the stream, and the player can walk all around the tower', () => {
    // No flood gets that far, see FLOOD_REACH in sim/streamWater.ts: the water knows nothing of these walls.
    for (const { center, half } of ruins.solids) expect(Math.abs(streamDistance(center.x, center.z)) - Math.hypot(half.x, half.z)).toBeGreaterThan(halfWidth(center.x) + 4)
    for (const [a, b] of [[-4, -4], [4, -4], [-4, 4], [4, 4], [0, 0]] as const) {
      const [x, z] = inTower(a, b)
      expect(limitToRange(x, z).limited, `${a}, ${b}`).toBe(false)
    }
  })

  it('has no trees, boulders or things inside', () => {
    const plants = layout.trees.map(({ x, y, z }) => ({ x, y, z }))
    const things = [...layout.boulders, ...layout.items].map(({ x, z }) => ({ x, y: -Infinity, z }))
    for (const { x, y, z } of [...plants, ...things]) {
      const [a, b] = localOf(TOWER, x, z)
      // Saplings have taken root on the broken wall and below the hole in the floor.
      const onWall = Math.max(Math.abs(a), Math.abs(b)) > TOWER.inner && y > SITE_LEVEL + 2
      const belowHole = Math.abs(a + 0.8) < 0.55 && Math.abs(b + 0.1) < 0.8 && y > -Infinity
      expect(Math.max(Math.abs(a), Math.abs(b)) > TOWER.inner + TOWER.wall || onWall || belowHole).toBe(true)
    }
  })

  it('numbers trees by their place in the list', () => {
    layout.trees.forEach(({ id }, n) => expect(id).toBe(n))
  })
})

describe('the walls', () => {
  it('can be seen from the stream: no crown hides the door and the window', () => {
    const canSee = thicket(layout.trees.filter(({ x, z }) => Math.abs(x - TOWER.x) < 26 && z > -12 && z < 22))
    const seenFrom = (x: number, distance: number): number => {
      const eye = vec3(x, terrainHeight(x, zAt(x, distance)) + 1.65, zAt(x, distance))
      const walls = wallsFacing(eye)
      return walls.filter((place) => canSee(eye, place)).length / walls.length
    }
    for (const x of [78, 80, 82, 84, 88, 92]) expect(seenFrom(x, 2.4), `from x ${x}`).toBeGreaterThan(0.85)
  })
})

describe('the way in', () => {
  it('is not blocked by bushes anywhere', () => {
    for (const { x, z, species } of layout.trees) if (SPECIES[species]!.name === 'bush') expect(onTrail(x, z)).toBeLessThan(0.3)
  })

  it('is shown by a trodden trail from the stream to the tower', () => {
    const [x, z] = inTower(TOWER.door, -4)
    expect(onTrail(x, z)).toBeGreaterThan(0.6)
    expect(terrainMasks(x, z).soil).toBeGreaterThan(0.4)
    expect(onTrail(...inTower(5, 5))).toBe(0)
  })
})

describe('the ground at the ruins', () => {
  it('is level in the tower', () => {
    for (const [a, b] of [[-2, -2], [2, 2], [0, 0], [-1, -3]] as const) expect(terrainHeight(...inTower(a, b))).toBeCloseTo(SITE_LEVEL, 1)
  })
})

describe('the tower', () => {
  it('shows no mortar that stands up alone from the broken walls', () => {
    const bare = ruins.stones.filter(({ kind, center, half }) => kind === 'mortar' && center.y + half.y > SITE_LEVEL + 2.6).filter(({ center, half }) => {
      const beside = ruins.stones.filter((stone) => stone.kind !== 'mortar' && levelDistance(stone.center, center) < 0.55)
      return Math.max(...beside.map((stone) => stone.center.y + stone.half.y)) < center.y + half.y - 0.05
    })
    expect(bare).toEqual([])
  })

  it('has lost its roof and most of the last floor, but not all of it', () => {
    const top = ruins.solids.filter(({ part }) => part === 'topFloor').reduce((sum, { half }) => sum + 4 * half.x * half.z, 0)
    const whole = (2 * TOWER.inner) ** 2
    expect(top).toBeGreaterThan(1.5)
    expect(top).toBeLessThan(whole * 0.25)
    const highest = SITE_LEVEL + TOWER.floors[2]
    const above = ruins.solids.filter(({ center, half, part }) => part !== 'wall' && center.y - half.y > highest + 0.1)
    expect(above).toEqual([])
  })

  it('is built from stones that all lie in the walls', () => {
    expect(ruins.stones.length).toBeGreaterThan(1500)
    expect(ruins.stones.length).toBeLessThan(6000)
    for (const { center, half, rotation } of ruins.stones) {
      expect(Number.isFinite(center.x + center.y + center.z)).toBe(true)
      expect(Math.min(half.x, half.y, half.z)).toBeGreaterThan(0.01)
      expect(Math.hypot(rotation.x, rotation.y, rotation.z, rotation.w)).toBeCloseTo(1, 5)
    }
  })
})

describe('daylight', () => {
  const at = ([x, z]: readonly [number, number], y: number): number => daylightAt({ x, y, z })

  it('is full in the forest and on top of the tower', () => {
    expect(at([60, 3], 0)).toBe(1)
    expect(at(inTower(1.9, -1.9), SITE_LEVEL + TOWER.floors[2] + 1.6)).toBeGreaterThan(0.95)
  })

  it('is dimmed under the first floor, less under the open stairs', () => {
    const hall = at(inTower(0, 0), SITE_LEVEL + 1)
    expect(hall).toBeGreaterThan(0.25)
    expect(hall).toBeLessThan(0.7)
    expect(at(inTower(0, 2), SITE_LEVEL + 1)).toBeGreaterThan(hall + 0.1)
  })
})

describe('the view from the top', () => {
  /** Whether no stone of the walls is on the line from the eyes of somebody on the last landing to a place of the stream. */
  const isInSight = (from: Place, x: number): boolean => {
    const eye = { x: placeIn(TOWER, ...from)[0], y: SITE_LEVEL + TOWER.floors[2] + 1.64, z: placeIn(TOWER, ...from)[1] }
    const to = { x, y: bedHeight(x) + 0.2, z: centerZ(x) }
    return ruins.stones.every((stone) => !crosses(stone, eye, to))
  }
  /** The line from one place to another in the axes of a block, cut by its six sides. */
  const crosses = ({ center, half, rotation: { x, y, z, w } }: Block, from: Vec3, to: Vec3): boolean => {
    const local = (p: Vec3): Vec3 => rotate({ x: -x, y: -y, z: -z, w }, sub(p, center))
    const [p, q] = [local(from), local(to)]
    const cuts = (['x', 'y', 'z'] as const).map((axis) => {
      const way = q[axis] - p[axis]
      const [one, other] = [(-half[axis] - p[axis]) / way, (half[axis] - p[axis]) / way]
      return [Math.min(one, other), Math.max(one, other)] as const
    })
    return Math.max(0, ...cuts.map(([enter]) => enter)) < Math.min(1, ...cuts.map(([, leave]) => leave))
  }

  it('reaches the stream in front of the tower', () => {
    expect([84, 88, 92, 95].filter((x) => isInSight([1.6, -2.05], x)).length).toBeGreaterThanOrEqual(3)
  })

  it('has no crown right in front of the gap toward the pond', () => {
    const line = Array.from({ length: 21 }, (_, n): Place => [2 + n * 0.5, -1.6 - n * 0.075])
    const crowns = layout.trees.filter(({ species }) => SPECIES[species]!.name !== 'bush').map(({ x, z }) => localOf(TOWER, x, z))
    for (const [a, b] of crowns.filter(([a]) => a > TOWER.inner + TOWER.wall)) expect(Math.min(...line.map(([la, lb]) => Math.hypot(la - a, lb - b))), `${a}, ${b}`).toBeGreaterThan(2)
  })

  it('reaches downstream to the pond', () => {
    const pond = Array.from({ length: 12 }, (_, n) => 118 + n * 3).filter((x) => pondWeight(x) > 0.5)
    expect(pond.length).toBeGreaterThan(3)
    expect(pond.filter((x) => isInSight([2.05, -1.4], x)).length).toBeGreaterThan(pond.length / 2)
  })
})
