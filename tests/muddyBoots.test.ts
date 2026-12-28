import { beforeAll, describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS } from '../src/config/settings'
import { length, sub, vec3, type Vec3 } from '../src/core/math'
import { Boots } from '../src/game/systems/boots'
import type { Simulation } from '../src/game/simulation'
import { Rainwater } from '../src/game/systems/rainwater'
import { SIDES } from '../src/player/skeleton'
import type { BootMark } from '../src/sim/bootMarks'
import { placeIn, TOWER } from '../src/world/site'
import { halfWidth, zAt } from '../src/world/stream'
import { SITE_LEVEL } from '../src/world/terrain'
import type { BranchNode } from '../src/world/treeSkeleton'
import { startSession, type Session } from './session'

/** The bank of deep mud at 82.5 m: here somebody walks along it, always so far from the water, metres. */
const MIRE = { from: 80.6, to: 84.2, beside: 0.6 } as const
const EAST = -Math.PI / 2
const spotAt = (x: number, fromWater: number): readonly [x: number, z: number] => [x, zAt(x, -(halfWidth(x) + fromWater))]
const headingTo = (from: Vec3, to: { readonly x: number; readonly z: number }): number => Math.atan2(from.x - to.x, from.z - to.z)

let sim: Simulation
let run: Session['run']
const dirt = () => sim.get(Boots).dirt

const walkThroughMud = (): void => {
  sim.player.teleport(...spotAt(MIRE.from, MIRE.beside))
  run(0.3)
  for (let t = 0; t < 5 && sim.player.feet.x < MIRE.to; t += 0.1) {
    const [x, z] = spotAt(sim.player.feet.x + 0.4, MIRE.beside)
    run(0.1, { yaw: headingTo(sim.player.feet, { x, z }), forward: 1 })
  }
}
/** As muddy as after such a walk. */
const inMuddyBoots = (): void => { for (let n = 0; n < 6; n++) for (const side of SIDES) sim.get(Boots).tread(side, { mud: 1, wipes: 'soft' }) }
/** Along the middle of the stream. */
const wade = (seconds: number): void => {
  for (let t = 0; t < seconds; t += 0.2) {
    const x = sim.player.feet.x + 0.8
    run(0.2, { yaw: headingTo(sim.player.feet, { x, z: zAt(x, 0) }), forward: 1 })
  }
}
/** The marks of what happens meanwhile. */
const marksOf = (what: () => void): readonly BootMark[] => {
  const first = sim.marks.total
  what()
  return sim.marks.slots.slice(first, sim.marks.total).filter((mark) => mark !== null)
}
/** A stretch of a fallen trunk that is thick and level enough to walk along, close to the ground. */
const trunk = () => {
  const stands = ({ x, y, z, r }: BranchNode): boolean => { const above = y + r - sim.ground.heightAt(x, z); return r > 0.18 && above > 0.25 && above < 0.7 }
  const [found] = sim.layout.wood.map(({ nodes }) => nodes.slice(nodes.findIndex(stands)).slice(0, 5)).filter((nodes) =>
    nodes.length === 5 && nodes.every(stands) && length(sub(nodes[4]!, nodes[0]!)) > 2 && Math.abs(nodes[4]!.y - nodes[0]!.y) < 0.35)
  expect(found).toBeDefined()
  return found!
}

describe('muddy boots', () => {
  beforeAll(async () => { ({ sim, run } = await startSession({ season: 'lateAutumn', weather: 'overcast' })) }, 60_000)

  it('come out of deep mud brown, and the stream washes them', () => {
    const before = dirt()
    walkThroughMud()
    expect(dirt().boots).toBeGreaterThan(Math.max(0.7, before.boots * 1.5))
    expect(dirt().trousers).toBeLessThan(0.6)
    sim.player.teleport(66, zAt(66, 0))
    wade(6)
    expect(dirt().boots).toBeLessThan(0.12)
    expect(dirt().soaked).toBeGreaterThan(0.03)
  })

  it('after a jump in a puddle the trousers are wet and spotted', () => {
    sim.get(Rainwater).stands(0.09)
    sim.player.teleport(-0.8, -6.1)
    run(0.5)
    const before = dirt()
    run(1 / 60, { jump: true })
    run(1)
    expect(dirt().trousers).toBeGreaterThan(before.trousers)
    expect(dirt().soaked).toBeGreaterThan(0.25)
  })

  it('leave prints on a trunk that lie on top of it, and none on the ground below', () => {
    inMuddyBoots()
    const [a, , , , b] = trunk()
    const top = vec3(a!.x, a!.y + a!.r + 0.02, a!.z)
    const prints = marksOf(() => {
      sim.player.resume(top, false)
      run(0.4, { yaw: headingTo(top, b!) })
      expect(sim.player.standsOn).toBe('wood')
      run(0.8, { yaw: headingTo(sim.player.feet, b!), forward: 1 })
    })
    const onIt = prints.filter(({ on }) => on !== null)
    expect(onIt.length).toBeGreaterThan(1)
    for (const { x, z, on, mud, earth, leaves, snow } of onIt) {
      expect(mud).toBeGreaterThan(0.3)
      expect([earth, leaves, snow]).toEqual([0, 0, 0])
      expect(on! - sim.ground.heightAt(x, z)).toBeGreaterThan(0.15)
    }
  })

  it('leave prints on the first floor of the tower, which fade from step to step and stay there', () => {
    inMuddyBoots()
    const floor = SITE_LEVEL + TOWER.floors[1]
    const prints = marksOf(() => {
      const [x, z] = placeIn(TOWER, -1.6, -1.5)
      const [toX, toZ] = placeIn(TOWER, 1.2, -1.5)
      sim.player.resume(vec3(x, floor, z), false)
      run(0.3)
      expect(sim.player.standsOn).toBe('planks')
      run(2, { yaw: headingTo(vec3(x, 0, z), { x: toX, z: toZ }), forward: 1 })
    })
    expect(prints.length).toBeGreaterThan(3)
    for (const { on } of prints) expect(on).toBeCloseTo(floor, 1)
    expect(prints.at(-1)!.mud).toBeLessThan(prints[0]!.mud * 0.8)
    // It rains outside.
    sim.configure({ ...DEFAULT_SETTINGS, weather: 'rain', intensity: 1 })
    run(2)
    for (const print of prints) expect(sim.marks.slots).toContain(print)
    sim.configure({ ...DEFAULT_SETTINGS, weather: 'overcast' })
  })
})

describe('muddy boots in the snow', () => {
  /** Across snow that nobody has walked on. */
  const crossSnow = (): readonly BootMark[] => marksOf(() => {
    sim.player.teleport(62, zAt(62, -7))
    run(0.2)
    run(5, { yaw: EAST, forward: 1 })
  }).filter(({ snow }) => snow > 0.3)

  it('deep mud is frozen and leaves them clean, but soil that a shovel turned over comes along, and less of it with every step', async () => {
    ({ sim, run } = await startSession({ season: 'winter', weather: 'snow', intensity: 1 }))
    walkThroughMud()
    const clean = crossSnow()
    expect(clean.length).toBeGreaterThan(6)
    for (const { mud } of clean) expect(mud).toBeLessThan(0.05)
    const [x, z] = [55, zAt(55, -7)]
    for (let n = 0; n < 5; n++) sim.ground.heap(x + 0.45 * n, z, 0.02)
    sim.player.teleport(x - 0.6, z)
    run(0.3)
    run(1.6, { yaw: EAST, forward: 1 })
    expect(dirt().boots).toBeGreaterThan(0.4)
    const muddy = crossSnow()
    expect(muddy[0]!.mud).toBeGreaterThan(0.25)
    expect(muddy.at(-1)!.mud).toBeLessThan(muddy[0]!.mud * 0.5)
  }, 60_000)
})
