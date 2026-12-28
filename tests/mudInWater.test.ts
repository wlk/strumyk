import { beforeAll, describe, expect, it } from 'vitest'
import { vec3, type Vec3 } from '../src/core/math'
import { MudBodies } from '../src/physics/mudBodies'
import { loadRapier } from '../src/physics/physicsWorld'
import { MudWash } from '../src/sim/mudWash'
import { Daub, type Lump } from '../src/world/daub'
import { halfWidth, zAt } from '../src/world/stream'
import { terrainHeight } from '../src/world/terrain'
import { streamScene } from './streamScene'

beforeAll(loadRapier)

const LOAD = 0.017
const DAM = 63
const [FROM, TO] = [58, 68]

/** A wall of mud across the stream, two lumps high, as it is thrown onto sticks. */
const wallAt = (x: number): readonly Vec3[] => {
  const half = halfWidth(x) + 0.3
  const across = Array.from({ length: Math.ceil((2 * half) / 0.2) + 1 }, (_, n) => zAt(x, -half + n * 0.2))
  return across.flatMap((z) => [0.05, 0.2].map((up) => vec3(x, terrainHeight(x, z) + up, z)))
}

const scene = () => {
  const { world, water, run } = streamScene(FROM, TO, 8)
  const daub = new Daub()
  new MudBodies(world, daub)
  water.followMud(daub)
  const carried: number[] = []
  const wash = new MudWash(daub, water.sim, (_x, _z, volume) => carried.push(volume))
  const upstream = (): number => water.sim.surfaceAt(DAM - 1.2, zAt(DAM - 1.2, 0))!
  const go = (seconds: number, isHeld: (lump: Lump) => boolean): void => {
    for (let t = 0; t < seconds; t += 0.5) { run(0.5); wash.step(0.5, [...daub.all], isHeld) }
  }
  return { daub, water, run, go, upstream, carried }
}

describe('mud in the stream', () => {
  it('a wall of mud on sticks holds the water back, and stays', () => {
    const { daub, go, upstream, carried } = scene()
    const open = scene()
    for (const at of wallAt(DAM)) daub.put(at, vec3(-1, 0, 0), LOAD)
    const volume = daub.volume()
    for (const one of [{ go }, open]) one.go(18, () => true)
    expect(upstream()).toBeGreaterThan(open.upstream() + 0.03)
    expect(daub.volume()).toBeGreaterThan(volume * 0.9)
    expect(carried.length).toBeLessThan(4)
  })

  it('without anything that holds it the stream takes it away within a minute or two, and none of it is lost', () => {
    const { daub, water, go, carried } = scene()
    const z = zAt(DAM, 0)
    daub.put(vec3(DAM, water.sim.surfaceAt(DAM, z)! - 0.03, z), vec3(0, 1, 0), LOAD)
    const volume = daub.volume()
    go(20, () => false)
    expect(daub.volume()).toBeLessThan(volume)
    expect(daub.volume() + carried.reduce((sum, part) => sum + part, 0)).toBeCloseTo(volume, 6)
    go(70, () => false)
    expect(daub.count).toBe(0)
  })

  it('on dry land nothing happens to it', () => {
    const { daub, go } = scene()
    const z = zAt(DAM, 3.5)
    daub.put(vec3(DAM, terrainHeight(DAM, z) + 0.5, z), vec3(0, 0, 1), LOAD)
    go(5, () => false)
    expect(daub.volume()).toBeCloseTo(LOAD, 6)
  })
})
