import { beforeAll, describe, expect, it, vi } from 'vitest'
import { DEFAULT_SETTINGS } from '../src/config/settings'
import { Simulation } from '../src/game/simulation'
import { Watching, type Onlooker } from '../src/game/systems/watching'
import { loadRapier, STEP } from '../src/physics/physicsWorld'
import { IDLE } from '../src/player/player'
import { LANDMARKS } from '../src/world/landmarks'
import { createLayout } from '../src/world/layout'
import { START } from '../src/world/places'
import { centerZ, zAt } from '../src/world/stream'

let sim: Simulation
const watch = (onlooker: Onlooker | null): void => sim.get(Watching).watch(onlooker)
const run = (seconds: number) => { for (let t = 0; t < seconds; t += STEP) { sim.step(IDLE, 0); sim.takeEvents() } }
const over = (x: number): Onlooker => ({ x, y: 5, z: centerZ(x), yaw: Math.PI / 2 })
const water = () => sim.water.sim
const depth = (x: number): number => water().depthAt(x, centerZ(x))
const flows = (x: number): boolean => [-2, -1, 0, 1, 2].some((dx) => Math.hypot(water().velocityAt(x + dx, centerZ(x + dx)).x, water().velocityAt(x + dx, centerZ(x + dx)).z) > 0.05)
/** Water and what moves in it at a place, as one number: the same twice only where nothing is simulated. */
const waterAt = (x: number): number => [-3, -2, -1, 0, 1, 2, 3].reduce((sum, dx) => sum + depth(x + dx) + water().velocityAt(x + dx, centerZ(x + dx)).x, 0)
const animalsNear = (x: number): number => sim.wildlife.animals.filter(({ position }) => Math.abs(position.x - x) < 60).length
const thingsNear = (x: number, within: number): number => [...sim.physics.nearby].filter(({ body }) => Math.abs(body.translation().x - x) < within).length
/** The old poles: far down the stream from where the walk begins, and a place of the map. */
const POLES = LANDMARKS.find(({ id }) => id === 'poles')!
/** As fast as the flight over the forest ever is, m/s. */
const FLIGHT_SPEED = 10.5

beforeAll(async () => {
  await loadRapier()
  sim = new Simulation(createLayout(), DEFAULT_SETTINGS, { settleSeconds: 0.5, waterSeconds: 1 })
}, 60_000)

describe('a camera that looks at the forest from elsewhere', () => {
  it('finds a place that nobody has been to alive: the water runs, and things lie there', () => {
    expect(water().isOpen(water().columnAt(POLES.x))).toBe(false)
    watch(over(POLES.x))
    run(2)
    expect(depth(POLES.x)).toBeGreaterThan(0.02)
    expect(flows(POLES.x)).toBe(true)
    expect(thingsNear(POLES.x, 20)).toBeGreaterThan(5)
  })

  it('only looks: no time passes for the forest because a camera turns up or goes away', () => {
    // After a jump by `teleport` the things come to rest and the water runs for seconds, without what holds it back.
    const [things, stream] = [vi.spyOn(sim.physics, 'step'), vi.spyOn(water(), 'step')]
    watch(null)
    watch(over(POLES.x - 150))
    watch(over(POLES.x))
    expect(things).not.toHaveBeenCalled()
    expect(stream).not.toHaveBeenCalled()
    vi.restoreAllMocks()
  })

  it('leaves the player where they are, and finds no places for them', () => {
    const { x, z } = sim.player.feet
    expect(Math.abs(x - START.x)).toBeLessThan(0.1)
    watch({ x: POLES.x, y: 5, z: POLES.z, yaw: 0 })
    run(1)
    expect(sim.player.feet.x).toBeCloseTo(x, 3)
    expect(sim.player.feet.z).toBeCloseTo(z, 3)
    expect(sim.discovered.map(({ id }) => id)).not.toContain(POLES.id)
  })

  it('has the forest ready ahead of a camera that flies up the stream', () => {
    let x = POLES.x
    for (let second = 0; second < 24; second++) {
      for (let t = 0; t < 1; t += STEP) {
        x -= FLIGHT_SPEED * STEP
        watch(over(x))
        sim.step(IDLE, 0)
        sim.takeEvents()
      }
      // As far as anybody sees through the mist of the usual day, and through that of a clear one.
      for (const ahead of [30, 60]) expect(water().isOpen(water().columnAt(x - ahead)), `${ahead} m ahead at ${x.toFixed(0)}`).toBe(true)
      expect(depth(x - 30)).toBeGreaterThan(0.005)
      expect(thingsNear(x - 30, 12), `things ahead at ${x.toFixed(0)}`).toBeGreaterThan(0)
    }
    expect(flows(x)).toBe(true)
  })

  it('gives the forest back to the player when it is gone', () => {
    const { x } = sim.player.feet
    // While the camera is far away, the water around the player stands still.
    watch(over(POLES.x))
    run(0.2)
    const left = waterAt(x)
    run(0.5)
    expect(waterAt(x)).toBe(left)
    watch(null)
    run(1)
    expect(flows(x)).toBe(true)
    expect(waterAt(x)).not.toBe(left)
    expect(thingsNear(x, 20)).toBeGreaterThan(5)
    expect(thingsNear(POLES.x, 20)).toBe(0)
    // The water stays where the camera was, as it stays where a walker has been.
    expect(depth(POLES.x)).toBeGreaterThan(0.02)
    expect(sim.remember({ yaw: 0, pitch: 0 }).player.x).toBeCloseTo(x, 3)
    expect(Math.abs(zAt(x, START.distance) - sim.player.feet.z)).toBeLessThan(0.2)
  })

  it('drives away whoever waited for the walk to begin, and they can be asked back', () => {
    const { x } = sim.player.feet
    sim.welcome('lateAutumn', START.yaw)
    expect(animalsNear(x)).toBeGreaterThan(0)
    watch(over(POLES.x))
    run(0.2)
    watch(null)
    run(0.2)
    // Left behind: nobody stays where nobody looks.
    expect(animalsNear(x)).toBe(0)
    sim.welcome('lateAutumn', START.yaw)
    expect(animalsNear(x)).toBeGreaterThan(0)
    expect(sim.wildlife.animals[0]!.action).toBe('graze')
  })
})
