import { beforeAll, describe, expect, it } from 'vitest'
import { smoothLine } from '../src/core/curve'
import { levelDistance } from '../src/core/math'
import { wornAtFeeder } from '../src/world/feeder/trail'
import { LANDMARKS } from '../src/world/landmarks'
import { createLayout } from '../src/world/layout'
import { mireAt } from '../src/world/mires'
import { stillLevel } from '../src/world/pools'
import type { Spot } from '../src/world/site'
import { PATH, wornAt } from '../src/world/spots/path'
import { halfWidth, streamDistance, zAt } from '../src/world/stream'
import { FOOTBRIDGE, JETTY } from '../src/world/structures'
import { terrainHeight } from '../src/world/terrain'
import { TO_FOOTBRIDGE, TO_JETTY, wornOnTrails } from '../src/world/trails'
import { SPECIES } from '../src/world/treeSkeleton'
import { seatSession, type SeatSession } from './seatSession'

/** The trails that lead to the footbridge and to the jetty. */

const layout = createLayout()
const TRAILS = [['to the footbridge', TO_FOOTBRIDGE], ['to the jetty', TO_JETTY]] as const
/** Half the width of somebody who walks there, and what is stepped onto without a thought, metres. */
const [BODY, STEP_UP] = [0.27, 0.27]
const line = (corners: readonly Spot[]): readonly Spot[] => smoothLine(corners, 6)
const placeOf = ([x, z]: Spot): { readonly x: number; readonly z: number } => ({ x, z })
/** The ends of a deck on the banks. */
const endOf = (x: number, distance: number): { readonly x: number; readonly z: number } => ({ x, z: zAt(x, distance) })
/** How high the planks of a deck are, metres. */
const deckAt = (x: number, [from, to]: readonly [number, number]): number => {
  const planks = layout.wood.filter(({ nodes, solid }) => solid && nodes.every((node) => Math.abs(node.x - x) < 0.8 && streamDistance(node.x, node.z) > from - 0.1 && streamDistance(node.x, node.z) < to + 0.1)
    && Math.abs(nodes[0]!.x - nodes.at(-1)!.x) > 1.2)
  expect(planks.length).toBeGreaterThan(30)
  return Math.max(...planks.map(({ nodes }) => nodes[1]!.y + nodes[1]!.r))
}

describe('the footbridge', () => {
  it('stands where the path along the slope comes down to the water', () => {
    const [x, , right] = [FOOTBRIDGE.x, FOOTBRIDGE.reach[0], FOOTBRIDGE.reach[1]]
    expect(levelDistance(PATH.at(-1)!, endOf(x, right))).toBeLessThan(1.2)
  })

  it('is reached from the deer feeder on the other side', () => {
    expect(wornAtFeeder(...TO_FOOTBRIDGE[0]!)).toBeGreaterThan(0.6)
    expect(levelDistance(placeOf(TO_FOOTBRIDGE.at(-1)!), endOf(FOOTBRIDGE.x, FOOTBRIDGE.reach[0]))).toBeLessThan(0.7)
  })

  it('has nothing on it that grew or lay there', () => {
    const { x, reach: [from, to] } = FOOTBRIDGE
    const isInTheWay = (at: { readonly x: number; readonly z: number }, size: number): boolean =>
      Math.abs(at.x - x) < 0.75 + size && streamDistance(at.x, at.z) > from - 1 - size && streamDistance(at.x, at.z) < to + 1 + size
    expect(layout.trees.filter((tree) => isInTheWay(tree, SPECIES[tree.species]!.radius * tree.scale)).map(({ species }) => SPECIES[species]!.name)).toEqual([])
    expect(layout.boulders.filter((stone) => isInTheWay(stone, stone.scale * 0.12))).toEqual([])
    // What lies in the water below it stays there.
    expect(layout.items.filter((item) => isInTheWay(item, 0) && Math.abs(streamDistance(item.x, item.z)) > 1)).toEqual([])
  })
})

describe('the jetty', () => {
  it('is reached from the hollow beech, along the shore', () => {
    const beech = LANDMARKS.find(({ id }) => id === 'beechHollow')!
    expect(levelDistance(placeOf(TO_JETTY[0]!), beech)).toBeLessThan(beech.reach)
    expect(levelDistance(placeOf(TO_JETTY.at(-1)!), endOf(JETTY.x, JETTY.reach[0]))).toBeLessThan(0.7)
  })
})

describe('both decks', () => {
  it.each([['footbridge', FOOTBRIDGE.x, FOOTBRIDGE.reach, [0, 1]], ['jetty', JETTY.x, JETTY.reach, [0]]] as const)('lie low enough to step onto: %s', (_, x, reach, ends) => {
    const deck = deckAt(x, reach)
    for (const n of ends) {
      const { z } = endOf(x, reach[n]! + (n === 0 ? -0.15 : 0.15))
      expect(deck - terrainHeight(x, z), `end ${n}`).toBeLessThan(STEP_UP)
      expect(deck - terrainHeight(x, z), `end ${n}`).toBeGreaterThan(0)
    }
  })
})

describe('trails', () => {
  it.each(TRAILS)('show on the ground all the way %s, and nowhere else', (_, trail) => {
    for (const [x, z] of line(trail)) expect(wornAt(x, z), `${x}, ${z}`).toBeGreaterThan(0.6)
    const [x, z] = trail[Math.floor(trail.length / 2)]!
    for (const [dx, dz] of [[3, 3], [-3, 3], [3, -3], [-3, -3]] as const) if (trail.every((place) => Math.hypot(place[0] - x - dx, place[1] - z - dz) > 2)) expect(wornOnTrails(x + dx, z + dz)).toBe(0)
  })

  it.each(TRAILS)('wind between the trees, stones and logs that were there before: %s', (_, trail) => {
    const places = line(trail)
    const roomTo = (at: { readonly x: number; readonly z: number }): number => Math.min(...places.map(([x, z]) => Math.hypot(at.x - x, at.z - z)))
    for (const tree of layout.trees) {
      const { name, radius, footprint } = SPECIES[tree.species]!
      expect(roomTo(tree) - (radius + footprint) * tree.scale, `${name} at ${tree.x.toFixed(1)}, ${tree.z.toFixed(1)}`).toBeGreaterThan(BODY + 0.15)
    }
    for (const stone of layout.boulders) expect(roomTo(stone) - stone.scale * 0.12, `boulder at ${stone.x.toFixed(1)}, ${stone.z.toFixed(1)}`).toBeGreaterThan(BODY)
    const isDeck = (x: number): boolean => Math.abs(x - FOOTBRIDGE.x) < 0.9 || Math.abs(x - JETTY.x) < 0.9
    for (const { nodes, solid } of layout.wood) if (solid) for (const node of nodes) if (node.r > 0.05 && !isDeck(node.x) && node.y - node.r - terrainHeight(node.x, node.z) < 1.9) {
      expect(roomTo(node) - node.r, `wood at ${node.x.toFixed(1)}, ${node.z.toFixed(1)}`).toBeGreaterThan(BODY)
    }
  })

  it('are free of loose things, which feet push aside', () => {
    expect(layout.items.filter(({ x, z }) => wornOnTrails(x, z) > 0.5).map(({ kind, x, z }) => `${kind} ${x.toFixed(1)}, ${z.toFixed(1)}`)).toEqual([])
  })

  it.each(TRAILS)('are never steep: %s', (_, trail) => {
    // The last bit is the step onto the planks.
    const places = line(trail).slice(0, -3)
    const steepness = places.slice(4).map(([x, z], n) => Math.abs(terrainHeight(x, z) - terrainHeight(...places[n]!)) / Math.hypot(x - places[n]![0], z - places[n]![1]))
    expect(Math.max(...steepness)).toBeLessThan(0.5)
  })

  it.each(TRAILS)('stay dry, and keep out of deep mud: %s', (_, trail) => {
    for (const [x, z] of line(trail)) {
      const where = `${x.toFixed(1)}, ${z.toFixed(1)}`
      if (Math.abs(streamDistance(x, z)) < halfWidth(x) + BODY) expect(terrainHeight(x, z), where).toBeGreaterThan(stillLevel(x))
      for (const [dx, dz] of [[0, 0], [BODY, 0], [-BODY, 0], [0, BODY], [0, -BODY]] as const) expect(mireAt(x + dx, z + dz), where).toBe(0)
    }
  })
})

describe('somebody who follows the trails', () => {
  let scene: SeatSession
  beforeAll(async () => { scene = await seatSession() }, 120_000)
  /** Walks from place to place. How many seconds it took, or Infinity for somebody who got stuck, how many of them on wood, and how deep the water was at the feet, metres. */
  const walk = (way: readonly Spot[], most: number): { readonly seconds: number; readonly onWood: number; readonly deepest: number } => {
    const { sim, look } = scene
    let [seconds, onWood, deepest] = [0, 0, 0]
    for (const [x, z] of way) while (levelDistance(sim.player.feet, { x, z }) > 0.5) {
      if (seconds > most) return { seconds: Infinity, onWood, deepest }
      const { feet } = sim.player
      look.yaw = Math.atan2(feet.x - x, feet.z - z)
      scene.go(0.1, { forward: 1 })
      seconds += 0.1
      if (sim.player.standsOnWood) onWood += 0.1
      const level = sim.water.sim.surfaceAt(feet.x, feet.z)
      deepest = Math.max(deepest, level === null ? 0 : level - feet.y)
    }
    return { seconds, onWood, deepest }
  }

  it('comes from the feeder over the footbridge to the path on the slope, with dry feet', () => {
    const { sim } = scene
    sim.player.teleport(...TO_FOOTBRIDGE[0]!)
    const there = walk(TO_FOOTBRIDGE, 75)
    expect(there.seconds).toBeLessThan(65)
    expect(there.deepest).toBeLessThan(0.02)
    const { x, reach } = FOOTBRIDGE
    const across = [reach[0] + 0.5, 0, reach[1] - 0.4].map((distance): Spot => [x, zAt(x, distance)])
    const over = walk(across, 8)
    expect(over.seconds).toBeLessThan(7)
    expect(over.onWood).toBeGreaterThan(1)
    expect(over.deepest).toBe(0)
    // The path begins right behind the bridge, and leads up.
    const up = PATH.toReversed().slice(2, 24).filter((__, n) => n % 3 === 0).map(({ x: px, z }): Spot => [px, z])
    expect(walk(up, 25).seconds).toBeLessThan(22)
    expect(sim.player.feet.y).toBeGreaterThan(terrainHeight(x, zAt(x, reach[1])) + 1)
  })

  it('comes from the hollow beech to the end of the jetty', () => {
    const { sim } = scene
    sim.player.teleport(...TO_JETTY[0]!)
    const there = walk(TO_JETTY, 80)
    expect(there.seconds).toBeLessThan(70)
    expect(there.deepest).toBeLessThan(0.02)
    const { x, reach } = JETTY
    const out = walk([[x, zAt(x, reach[0] + 1)], [x, zAt(x, reach[1] - 0.6)]], 8)
    expect(out.seconds).toBeLessThan(7)
    expect(out.onWood).toBeGreaterThan(1)
    // More than a metre above the bottom of the lake, on the planks and not beside them.
    expect(sim.player.feet.y).toBeGreaterThan(terrainHeight(x, zAt(x, reach[1] - 0.6)) + 1)
  })
})
