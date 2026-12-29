import { beforeAll, describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS } from '../src/config/settings'
import { Simulation } from '../src/game/simulation'
import { FILTER, loadRapier, STEP } from '../src/physics/physicsWorld'
import { IDLE, type MoveIntent } from '../src/player/player'
import { createLayout } from '../src/world/layout'
import { placeAt, PLACES } from '../src/world/places'
import { BEAVER_DAM, SOURCE_X, WORLD, zAt } from '../src/world/stream'
import { FOOTBRIDGE, JETTY, LODGE } from '../src/world/structures'
import { terrainHeight } from '../src/world/terrain'

let sim: Simulation
const EAST = -Math.PI / 2
const run = (seconds: number, intent: MoveIntent = IDLE) => { for (let t = 0; t < seconds; t += STEP) { sim.step(intent, 0); sim.takeEvents() } }
const water = () => sim.water.sim
/** Litres per second through the whole width of the stream. */
const flowAt = (x: number): number => {
  const { nz, cell, minX, minZ } = water()
  const i = Math.floor((x - minX) / cell)
  return Array.from({ length: nz }, (_, k) => {
    const [px, pz] = [minX + (i + 0.5) * cell, minZ + (k + 0.5) * cell]
    return water().depthAt(px, pz) * water().velocityAt(px, pz).x * cell * 1000
  }).reduce((a, b) => a + b, 0)
}
const level = (x: number, d = 0): number => water().surfaceAt(x, zAt(x, d)) ?? Number.NaN

beforeAll(async () => {
  await loadRapier()
  sim = new Simulation(createLayout(), DEFAULT_SETTINGS)
}, 60_000)

describe('the way from the source to the lake', () => {
  it('is five times as long as before and has many places', () => {
    expect(WORLD.playMaxX - WORLD.playMinX).toBeGreaterThan(227 * 4.9)
    expect(new Set(PLACES.map(({ name }) => name)).size).toBeGreaterThanOrEqual(15)
    expect(placeAt(-420)).toBe('brook')
    expect(placeAt(-372)).toBe('canyon')
    expect(placeAt(20)).toBe('ravine')
    expect(placeAt(630)).toBe('lake')
  })

  it('begins between rocks: dry above, a running stream below', () => {
    sim.teleport(SOURCE_X + 8, zAt(SOURCE_X + 8, 2))
    run(4)
    // Rain may stand in a hollow there, but nothing runs.
    for (let x = WORLD.minX + 1; x < SOURCE_X - 1; x += 0.5) for (let d = -4; d <= 4; d += 0.5) {
      const z = zAt(x, d)
      const { x: along, z: across } = water().velocityAt(x, z)
      if (water().depthAt(x, z) > 0.002) expect(Math.hypot(along, across)).toBeLessThan(0.01)
    }
    expect(flowAt(SOURCE_X + 3)).toBeGreaterThan(5)
    expect(flowAt(SOURCE_X + 12)).toBeGreaterThan(5)
    const close = sim.layout.boulders.filter(({ x, z }) => Math.hypot(x - SOURCE_X, z - zAt(SOURCE_X, 0)) < 2.5)
    expect(close.length).toBeGreaterThanOrEqual(6)
  })

  it('the beaver pond is calm, stands high behind the dam and runs over it', () => {
    sim.teleport(BEAVER_DAM.x + 10, zAt(BEAVER_DAM.x + 10, 4))
    const before = [-25, -12, -5].map((dx) => level(BEAVER_DAM.x + dx))
    run(5)
    const after = [-25, -12, -5].map((dx) => level(BEAVER_DAM.x + dx))
    after.forEach((y, n) => expect(Math.abs(y - before[n]!)).toBeLessThan(0.04))
    expect(after[2]! - level(BEAVER_DAM.x + 5)).toBeGreaterThan(0.45)
    expect(flowAt(BEAVER_DAM.x + 5)).toBeGreaterThan(4)
  })

  it('the lodge of the beavers lies on its mound and reaches into the water', () => {
    const sticks = sim.layout.wood.filter(({ nodes }) => nodes.every(({ x, z }) => Math.abs(x - LODGE.x) < 5 && Math.abs(z - zAt(LODGE.x, LODGE.distance)) < 5))
    expect(sticks.length).toBeGreaterThan(300)
    const surface = level(BEAVER_DAM.x - 5)
    const ends = sticks.flatMap(({ nodes }) => [nodes[0]!, nodes.at(-1)!])
    expect(ends.filter(({ y }) => y < surface).length).toBeGreaterThan(40)
    const hovering = sticks.filter(({ nodes }) => nodes.every(({ x, y, z }) => y > Math.max(surface, terrainHeight(x, z)) + 0.85))
    expect(hovering).toHaveLength(0)
  })

  it.each([['footbridge', FOOTBRIDGE.x], ['jetty', JETTY.x]] as const)('the %s stands above the water and carries the player', (_, x) => {
    const reach = x === JETTY.x ? JETTY.reach : FOOTBRIDGE.reach
    const start = zAt(x, reach[0] - 1.2)
    sim.teleport(x + 0.2, start)
    let onWood = 0
    for (let t = 0; t < 4; t += STEP) {
      sim.step({ ...IDLE, forward: 1, yaw: Math.PI }, 0)
      if (sim.player.standsOnWood) onWood += STEP
      const { feet } = sim.player
      if (feet.z > zAt(x, reach[1] - 0.6)) break
    }
    const { feet } = sim.player
    expect(onWood).toBeGreaterThan(1)
    expect(feet.z - start).toBeGreaterThan(3)
    expect(feet.y).toBeGreaterThan(level(x) + 0.2)
  })

  it('the lake stays within its banks', () => {
    sim.teleport(630, zAt(630, -10))
    run(3)
    for (const x of [614, 624, 634, 644, 650]) for (const d of [-11, 11]) expect(water().depthAt(x, zAt(x, d)), `${x}, ${d}`).toBeLessThan(0.01)
    expect(Math.abs(level(620) - level(648))).toBeLessThan(0.02)
  })

  it('a dam is still there after a long walk, and so is the water behind it', () => {
    const x = 70
    sim.teleport(x + 2, zAt(x + 2, 3))
    const step = () => level(x - 1.5) - level(x + 1.5)
    const free = step()
    for (let d = -1.6; d <= 1.6; d += 0.2) sim.ground.heap(x, zAt(x, d), 0.035)
    const soil = () => [-1, -0.5, 0, 0.5, 1].map((d) => sim.ground.changeAt(x, zAt(x, d)))
    run(12)
    const [heaped, dammed] = [soil(), step()]
    expect(Math.min(...heaped)).toBeGreaterThan(0.3)
    expect(dammed).toBeGreaterThan(free + 0.03)
    sim.teleport(400, zAt(400, 4))
    run(1)
    sim.teleport(x + 2, zAt(x + 2, 3))
    soil().forEach((height, n) => expect(height).toBeCloseTo(heaped[n]!, 3))
    expect(step()).toBeGreaterThan(dammed - 0.01)
  })

  it('the ground is there before a running player, and things far away rest', () => {
    sim.teleport(180, zAt(180, 3))
    for (let n = 0; n < 6; n++) {
      run(1, { ...IDLE, forward: 1, run: true, yaw: EAST })
      const { x } = sim.player.feet
      for (const ahead of [0, 20, 40, 60]) {
        const hit = sim.physics.castRay({ x: x + ahead, y: 60, z: zAt(x + ahead, 6) }, { x: 0, y: -1, z: 0 }, 120, FILTER.solid)
        expect(hit, `ground ${ahead} m ahead of ${x}`).not.toBeNull()
      }
    }
    expect(sim.player.feet.x).toBeGreaterThan(200)
    const awake = [...sim.physics.items.values()].filter(({ body }) => body.isEnabled() && body.isDynamic() && !body.isSleeping())
    for (const { body } of awake) expect(Math.abs(body.translation().x - sim.player.feet.x)).toBeLessThan(110)
  })
})
