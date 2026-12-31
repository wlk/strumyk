import { beforeAll, describe, expect, it } from 'vitest'
import { distance } from '../src/core/math'
import { loadRapier, PhysicsWorld, STEP } from '../src/physics/physicsWorld'
import { IDLE, Player } from '../src/player/player'
import { Habitat } from '../src/sim/fauna/habitat'
import { StreamWater } from '../src/sim/streamWater'
import { Ground } from '../src/world/ground'
import { createLayout, type FallenWood } from '../src/world/layout'
import { localOf, placeIn } from '../src/world/site'
import { BROOK, brookAt } from '../src/world/spots/brook'
import { PATH, wornAt } from '../src/world/spots/path'
import { FRAMES, SCARP } from '../src/world/spots/places'
import { bedHeight, WORLD, zAt } from '../src/world/stream'
import { limitToRange } from '../src/world/land/range'
import { terrainHeight, terrainMasks, unshapedHeight } from '../src/world/terrain'
import { SPECIES } from '../src/world/treeSkeleton'
import { trunkPieces } from '../src/world/treeShapes'
import { TreeIndex } from '../src/world/woods'
import { addEditableGround, INFLOW } from './streamScene'

beforeAll(loadRapier)

const layout = createLayout()
const { spots } = layout
type Name = keyof typeof FRAMES
const at = (name: Name, a: number, b: number): readonly [number, number] => placeIn(FRAMES[name], a, b)
const heightAt = (name: Name, a: number, b: number): number => terrainHeight(...at(name, a, b))
const around = <T>(count: number, place: (angle: number) => T): readonly T[] => Array.from({ length: count }, (_, n) => place((n / count) * Math.PI * 2))

/** Some things far from all of these places, as they lay before there were any: number, kind, x, z. */
const UNTOUCHED = [
  [100, 'rock', -393.924, -1.078], [400, 'log', -198.01, 5.154], [600, 'stick', -56.797, -4.287], [800, 'rock', 83.58, 3.636],
  [1000, 'log', 215.43, 10.214], [1200, 'rock', 363.888, -4.923], [1400, 'stick', 493.67, -11.428], [1642, 'log', 654.201, 7.024],
] as const

/** What these places change of the ground. */
const shapedBy = (x: number, z: number): number => terrainHeight(x, z) - unshapedHeight(x, z)

/** The largest step in that on the way from one place to another, found by halving where it rises most. */
const jumpBetween = ([ax, az]: readonly [number, number], [bx, bz]: readonly [number, number], until: number): number => {
  let [from, to, low, high] = [0, 1, shapedBy(ax, az), shapedBy(bx, bz)]
  const long = Math.hypot(bx - ax, bz - az)
  while ((to - from) * long > until) {
    const middle = (from + to) / 2
    const height = shapedBy(ax + (bx - ax) * middle, az + (bz - az) * middle)
    if (Math.abs(height - low) > Math.abs(high - height)) [to, high] = [middle, height]
    else [from, low] = [middle, height]
  }
  return Math.abs(high - low)
}

/** A stretch of the forest with all that somebody can bump into. */
const stretch = (minX: number, maxX: number): { readonly world: PhysicsWorld; readonly ground: Ground } => {
  const [world, ground] = [new PhysicsWorld(), new Ground({ minX, maxX })]
  addEditableGround(world, ground)
  for (const [minZ, maxZ] of [[-23, -13.6], [13.6, 23]] as const) world.addGround(terrainHeight, { minX, maxX, minZ, maxZ }, 0.5)
  const isHere = (x: number): boolean => x > minX && x < maxX
  for (const { nodes, solid } of layout.wood) if (solid && isHere(nodes[0]!.x)) {
    nodes.slice(1).forEach((b, i) => world.addCapsule(nodes[i]!, b, (nodes[i]!.r + b.r) / 2, { type: 'wood' }))
  }
  for (const boulder of layout.boulders) if (isHere(boulder.x)) world.addBoulder(boulder)
  for (const tree of layout.trees) if (isHere(tree.x) && Math.abs(tree.z) < 23) {
    for (const { a, b, radius } of trunkPieces(tree)) world.addCapsule(a, b, radius, { type: 'tree', id: tree.id })
  }
  world.step()
  return { world, ground }
}

/** Walk from place to place, looking at the next one. Returns how close the last one came. */
const walkAlong = (world: PhysicsWorld, ground: Ground, places: readonly (readonly [number, number])[], seconds: number, crouch = false): number => {
  const [[x0, z0], ...rest] = [places[0]!, ...places.slice(1)]
  const player = new Player(world, x0, z0, (x, z) => (Math.abs(z) < WORLD.halfZ ? ground.heightAt(x, z) : terrainHeight(x, z)))
  const last = places.at(-1)!
  let next = 0
  for (let t = 0; t < seconds && next < rest.length; t += STEP) {
    const [x, z] = rest[next]!
    const { feet } = player
    if (Math.hypot(x - feet.x, z - feet.z) < 0.45) next++
    player.step({ ...IDLE, forward: 1, crouch, yaw: Math.atan2(-(x - feet.x), -(z - feet.z)) }, STEP)
    world.step()
  }
  return Math.hypot(player.feet.x - last[0], player.feet.z - last[1])
}

describe('the places of the photos 3 to 11', () => {
  it.each(Object.entries(FRAMES))('the player gets to: %s', (_, { x, z }) => {
    expect(limitToRange(x, z).limited).toBe(false)
  })

  it('leave the things in the rest of the forest where they were', () => {
    // Bark, fungi and moss come after them, and then what lies on the land beside the valley.
    expect(layout.items.findIndex(({ kind }) => ['bark', 'fungus', 'moss'].includes(kind))).toBe(1643)
    for (const [id, kind, x, z] of UNTOUCHED) {
      const item = layout.items[id]!
      expect(item, `number ${id}`).toMatchObject({ id, kind })
      expect(Math.hypot(item.x - x, item.z - z), `number ${id}`).toBeLessThan(0.01)
    }
  })

  it('shape the ground without steps', () => {
    const [across, along, mesh] = [36, 130, 0.5]
    const steps = Object.values(FRAMES).filter((frame) => frame !== FRAMES.bank).flatMap(({ x: x0, z: z0 }) => Array.from({ length: across * along }, (_, n) => {
      const [x, z] = [x0 + (n % along - along / 2) * mesh, z0 + (Math.floor(n / along) - across / 2) * mesh]
      return { x, z, jump: Math.max(jumpBetween([x, z], [x + mesh, z], 0.0005), jumpBetween([x, z], [x, z + mesh], 0.0005)) }
    }))
    expect(steps.filter(({ jump }) => jump > 0.006)).toEqual([])
  })

  it('have no trees, boulders or things in their paths, brooks and clearings', () => {
    const things = [...layout.trees.filter(({ species }) => SPECIES[species]!.height > 3), ...layout.boulders, ...layout.items]
    for (const { x, z } of things) {
      expect(wornAt(x, z), `on the path at ${x}, ${z}`).toBeLessThan(0.5)
      expect(brookAt(x, z), `in the brook at ${x}, ${z}`).toBeLessThan(0.5)
    }
    const [cx, cz] = at('clearing', 0, 0)
    expect(things.filter(({ x, z }) => Math.hypot(x - cx, z - cz) < 2.5)).toEqual([])
  })

  it('numbers trees and things by their place in the list', () => {
    layout.trees.forEach(({ id }, n) => expect(id).toBe(n))
    layout.items.forEach(({ id }, n) => expect(id).toBe(n))
  })
})

describe('the shape of the ground', () => {
  it('has a hollow with mounds around it', () => {
    const middle = heightAt('hollow', 0, 0.4)
    for (const height of around(12, (angle) => Math.max(...[3, 3.6, 4.2, 5, 6].map((r) => heightAt('hollow', Math.cos(angle) * r * 1.3, 0.4 + Math.sin(angle) * r))))) expect(height - middle).toBeGreaterThan(0.45)
  })

  it('has a wide bowl behind a ridge, with a slope on the other side', () => {
    const floor = heightAt('bowl', 0, 0)
    for (const a of [-6, -3, 0, 3, 6]) expect(heightAt('bowl', a, -6) - floor, `ridge at ${a}`).toBeGreaterThan(0.7)
    expect(heightAt('bowl', 0, 9) - floor).toBeGreaterThan(2.2)
  })

  it('has an undercut bank: a wall as high as a child, set back behind a terrace', () => {
    for (const [x, d] of SCARP.slice(2, -2)) {
      const [below, above] = [terrainHeight(x, zAt(x, d - 0.25)), terrainHeight(x, zAt(x, d + 0.25))]
      expect(above - below, `x = ${x}`).toBeGreaterThan(0.75)
      expect(below - bedHeight(x)).toBeGreaterThan(0.4)
    }
  })

  it('has a path across the slope on which one walks level', () => {
    const across = PATH.slice(8, -8).map(({ x, z }) => Math.abs(terrainHeight(x, z + 0.3) - terrainHeight(x, z - 0.3)) / 0.6)
    expect(across.toSorted((a, b) => a - b)[Math.floor(across.length * 0.9)]).toBeLessThan(0.16)
    for (const { x, z } of PATH.slice(4, -4)) expect(terrainMasks(x, z).soil, `at ${x}`).toBeGreaterThan(0.35)
  })

  it('has a side brook that runs downhill between low banks', () => {
    BROOK.slice(1).forEach(({ y }, n) => expect(y).toBeLessThanOrEqual(BROOK[n]!.y))
    for (const { x, z, y } of BROOK.slice(2, -5)) {
      expect(Math.abs(terrainHeight(x, z) - y)).toBeLessThan(0.12)
      expect(terrainMasks(x, z).sand, `at ${x}`).toBeGreaterThan(0.6)
    }
    const mouth = BROOK.at(-1)!
    expect(mouth.y - bedHeight(mouth.x)).toBeLessThan(0.08)
  })
})

describe('walking there', () => {
  it('goes along the whole path without a jump', () => {
    const { world, ground } = stretch(-136, -66)
    const places = PATH.filter((_, n) => n % 2 === 0).map(({ x, z }) => [x, z] as const)
    expect(walkAlong(world, ground, places, 75)).toBeLessThan(1)
  })

  it('animals go around the shelter of sticks', () => {
    const habitat = new Habitat(layout, new TreeIndex(layout.trees), { heightAt: terrainHeight, surfaceAt: () => null })
    const [x, z] = spots.shelter.middle
    const closed = around(16, (angle) => Array.from({ length: 16 }, (_, n) => n * 0.1)
      .some((far) => !habitat.isFree(x + Math.cos(angle) * far, z + Math.sin(angle) * far, 0.25)))
    // Somewhere there is the door.
    expect(closed.filter(Boolean).length).toBeGreaterThanOrEqual(12)
  })

  it('leads into the shelter of sticks for somebody who crouches', () => {
    const { world, ground } = stretch(148, 174)
    const { door, middle } = spots.shelter
    expect(walkAlong(world, ground, [door, middle], 5, true)).toBeLessThan(0.5)
  })

  it.each([['clearing', [-4, -1.5], [4.2, 0.8]], ['bowl', [-5, -1], [6, 0.5]], ['hollow', [-1.8, 1], [1.5, 0.2]]] as const)('is free through the middle: %s', (name, [a0, b0], [a1, b1]) => {
    const { x } = FRAMES[name]
    const { world, ground } = stretch(x - 16, x + 16)
    expect(walkAlong(world, ground, [at(name, a0, b0), at(name, a1, b1)], 9)).toBeLessThan(0.6)
  })
})

describe('old wood', () => {
  const near = (name: Name, within: number): readonly FallenWood[] =>
    layout.wood.filter(({ nodes }) => nodes.every(({ x, z }) => Math.hypot(...localOf(FRAMES[name], x, z)) < within))

  it('a fallen giant lies on the ground, more than a metre thick and fifteen metres long', () => {
    const thick = near('giant', 11).filter(({ nodes, solid, skin }) => solid && (skin === 'flaked' || skin === 'smooth') && Math.max(...nodes.map(({ r }) => r)) > 0.4)
    expect(thick.length).toBeGreaterThanOrEqual(2)
    const along = thick.flatMap(({ nodes }) => nodes.map(({ x, z, r }) => ({ a: localOf(FRAMES.giant, x, z)[0], r })))
    expect(Math.max(...along.map(({ a }) => a)) - Math.min(...along.map(({ a }) => a))).toBeGreaterThan(14.5)
    // Not only at its foot.
    expect(along.filter(({ a, r }) => Math.abs(a) < 2 && r > 0.5).length).toBeGreaterThan(3)
    for (const { nodes } of thick.filter(({ skin }) => skin === 'flaked')) for (const { x, y, z, r } of nodes) {
      expect(y - r - terrainHeight(x, z)).toBeLessThan(0.45)
      expect(y + r - terrainHeight(x, z)).toBeGreaterThan(0.4)
    }
  })

  it('bracket fungi grow out of wood, not out of the air', () => {
    expect(spots.brackets.length).toBeGreaterThan(40)
    const wood = layout.wood.filter(({ solid }) => solid)
    for (const { x, y, z, out } of spots.brackets) {
      const gap = Math.min(...wood.flatMap(({ nodes }) => nodes.slice(1).map((b, n) => {
        const a = nodes[n]!
        const [dx, dy, dz] = [b.x - a.x, b.y - a.y, b.z - a.z]
        const t = Math.min(1, Math.max(0, ((x - a.x) * dx + (y - a.y) * dy + (z - a.z) * dz) / (dx * dx + dy * dy + dz * dz)))
        return Math.abs(Math.hypot(x - a.x - dx * t, y - a.y - dy * t, z - a.z - dz * t) - (a.r + (b.r - a.r) * t))
      })))
      expect(gap).toBeLessThan(0.06)
      expect(Math.hypot(out.x, out.y, out.z)).toBeCloseTo(1, 5)
    }
  })

  it('sawn faces close the ends of logs', () => {
    expect(spots.cuts.length).toBeGreaterThan(10)
    for (const { center, normal, r } of spots.cuts) {
      expect(Math.hypot(normal.x, normal.y, normal.z)).toBeCloseTo(1, 5)
      const end = layout.wood.some(({ nodes }) => [nodes[0]!, nodes.at(-1)!].some((n) => distance(n, center) < 0.03 && Math.abs(n.r - r) < 0.03))
      expect(end).toBe(true)
    }
  })

  it('poles lie piled up on a stump', () => {
    const poles = near('pile', 4).filter(({ solid, nodes }) => solid && nodes[0]!.r < 0.13)
    expect(poles.length).toBeGreaterThan(14)
    const top = Math.max(...poles.flatMap(({ nodes }) => nodes.map(({ x, y, z }) => y - terrainHeight(x, z))))
    expect(top).toBeGreaterThan(0.45)
    expect(top).toBeLessThan(1.3)
  })
})

describe('the side brook', () => {
  it('carries water of its own into the stream', () => {
    const ground = new Ground({ minX: -164, maxX: -132 })
    const water = new StreamWater(ground)
    water.open(0, water.sim.nx, INFLOW)
    water.settle(INFLOW, 45)
    const wet = BROOK.filter(({ x, z }) => water.sim.depthAt(x, z) > 0.003)
    expect(wet.length).toBeGreaterThan(BROOK.length * 0.9)
    expect(water.sim.dischargeAt(-138)).toBeGreaterThan(water.sim.dischargeAt(-158) * 1.03)
  })
})
