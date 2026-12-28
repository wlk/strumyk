import { beforeAll, describe, expect, it } from 'vitest'
import { loadRapier } from '../src/physics/physicsWorld'
import { Sediment } from '../src/sim/sediment'
import { Silt } from '../src/sim/silt'
import { centerZ, zAt } from '../src/world/stream'
import { streamScene, pileRocks } from './streamScene'

beforeAll(loadRapier)

const X = 40
/** The same rhythm as in the game: see `Erosion`. */
const WASH_SECONDS = 0.5

const scene = () => {
  const { run, ...rest } = streamScene(X - 4, X + 5, 8)
  const silt = new Silt(rest.water.sim)
  const sediment = new Sediment(rest.ground, rest.water, silt)
  const flow = (seconds: number) => {
    for (let t = 0; t < seconds; t += WASH_SECONDS) {
      run(WASH_SECONDS)
      sediment.step(WASH_SECONDS)
      silt.update(WASH_SECONDS)
    }
  }
  return { ...rest, silt, flow }
}
type Scene = ReturnType<typeof scene>
/** Soil above the original ground in a part of the stream, cubic metres. */
const soilBetween = ({ ground }: Scene, from: number, to: number): number => {
  let sum = 0
  const [i0, i1] = [from, to].map((x) => Math.round((x - ground.minX) / ground.cell)) as [number, number]
  for (let c = i0 * ground.nz; c < i1 * ground.nz; c++) sum += ground.change[c]!
  return sum * ground.cell ** 2
}
const LOAD = 0.017

describe('soil that nothing holds', () => {
  it('dissolves in the stream after a while, clouds the water, and comes to lie further down', () => {
    const s = scene()
    const z = centerZ(X)
    s.ground.heap(X, z, LOAD)
    const top = s.ground.changeAt(X, z)
    s.flow(5)
    expect(s.ground.changeAt(X, z), 'it does not vanish at once').toBeGreaterThan(top * 0.6)
    expect(Math.max(...[0.3, 0.6, 1].map((way) => s.silt.at(X + way, centerZ(X + way))))).toBeGreaterThan(0.05)
    s.flow(100)
    expect(s.ground.changeAt(X, z)).toBeLessThan(top * 0.25)
    const below = soilBetween(s, X + 0.6, X + 4.5)
    expect(below, 'some of it has settled').toBeGreaterThan(LOAD * 0.05)
    expect(soilBetween(s, X - 3.5, X + 4.5), 'and none of it came from nowhere').toBeLessThanOrEqual(LOAD * 1.0001)
  })

  it('gives in as a dam: the water finds its way through', () => {
    const s = scene()
    for (let round = 0; round < 3; round++) for (let d = -1.2; d <= 1.2; d += 0.2) s.ground.heap(X, zAt(X, d), LOAD)
    const lowest = () => Math.min(...[-0.3, -0.1, 0.1, 0.3].map((d) => s.ground.changeAt(X, zAt(X, d))))
    const before = lowest()
    s.flow(40)
    expect(lowest(), 'it holds back the stream at first').toBeGreaterThan(before * 0.7)
    let more = 0
    for (; more < 600 && lowest() > before * 0.4; more += 20) s.flow(20)
    expect(more, 'seconds until it gave in').toBeLessThan(600)
  }, 90_000)
})

describe('soil that something holds', () => {
  it('stays between rocks across the stream', () => {
    const s = scene()
    pileRocks(s.world, X)
    s.flow(3)
    const loads = [-0.4, -0.2, 0, 0.2, 0.4]
    for (const d of loads) s.ground.heap(X - 0.1, zAt(X - 0.1, d), LOAD * 0.6)
    const left = () => loads.reduce((sum, d) => sum + s.ground.changeAt(X - 0.1, zAt(X - 0.1, d)), 0)
    const before = left()
    s.flow(120)
    expect(left()).toBeGreaterThan(before * 0.7)
  }, 60_000)

  it('stays on dry ground', () => {
    const s = scene()
    const z = zAt(X, 5)
    s.ground.heap(X, z, LOAD)
    const before = s.ground.changeAt(X, z)
    s.flow(30)
    expect(s.ground.changeAt(X, z)).toBe(before)
  })
})
