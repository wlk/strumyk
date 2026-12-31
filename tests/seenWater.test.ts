import * as THREE from 'three'
import { beforeAll, describe, expect, it } from 'vitest'
import { loadRapier } from '../src/physics/physicsWorld'
import { QUALITY } from '../src/render/quality'
import { WaterSurface } from '../src/render/waterSurface'
import { IceSheet } from '../src/sim/iceSheet'
import { RainPools } from '../src/sim/rainPools'
import { Silt } from '../src/sim/silt'
import { StreamWater } from '../src/sim/streamWater'
import { WaterSim } from '../src/sim/waterSim'
import { Ground } from '../src/world/ground'
import { zAt } from '../src/world/stream'
import { eyesAt } from './viewers'

beforeAll(loadRapier)

const FLOW = 0.02
/** Longer than the time after which the map is written again in any case, and much shorter. Seconds. */
const [LATER, AT_ONCE] = [1, 0.001]

const surfaceOf = (sim: WaterSim, ground: Ground, pools: Pick<RainPools, 'eachSpan'> = { eachSpan: () => undefined }): WaterSurface =>
  new WaterSurface(sim, ground, new IceSheet(sim), new Silt(sim), pools, QUALITY.low)

/** The squares of water that are drawn, each by its first corner. */
const drawnBy = ({ mesh }: WaterSurface): ReadonlySet<number> => {
  const { index, drawRange } = mesh.geometry
  const used = (index!.array as Uint32Array).subarray(0, drawRange.count)
  return mesh.visible ? new Set(Array.from({ length: used.length / 6 }, (_, n) => used[n * 6]!)) : new Set()
}
const mapOf = ({ texture }: WaterSurface): Float32Array => texture.image.data as Float32Array

/** A stretch of the stream of so many metres, with all of its water in the map. */
const streamOf = (metres: number) => {
  const ground = new Ground({ minX: 0, maxX: metres })
  const water = new StreamWater(ground)
  water.open(0, water.sim.nx, FLOW)
  water.settle(FLOW, 1)
  const { sim } = water
  const corner = new THREE.Vector3()
  /** Whether a corner of the water is in the picture. */
  const isInPicture = (map: Float32Array, at: number, eyes: THREE.PerspectiveCamera): boolean => {
    corner.set(sim.minX + (Math.floor(at / sim.nz) + 0.5) * sim.cell, map[at * 4]!, sim.minZ + ((at % sim.nz) + 0.5) * sim.cell).project(eyes)
    return Math.abs(corner.x) < 1 && Math.abs(corner.y) < 1 && corner.z < 1
  }
  /** Where the eyes of somebody are who stands on the right bank, and how high above the water. Metres. */
  const besideAt = (x: number): readonly [number, number, number] => [x, sim.surfaceAt(x, zAt(x, 0))! + 1.9, zAt(x, 3)]
  return { ground, sim, isInPicture, besideAt }
}

describe('of all the water around the eyes', () => {
  it('that in the picture is as new as if all of it had been written, wherever somebody looks', () => {
    const { ground, sim, isInPicture, besideAt } = streamOf(60)
    const [all, some] = [surfaceOf(sim, ground), surfaceOf(sim, ground)]
    let [compared, saved] = [0, 0]
    for (let n = 0; n < 60; n++) {
      // Along the stream, turning all the time, with looks at the feet and at the sky, while the water rises.
      const x = 20 + n * 0.3
      const eyes = eyesAt({ at: besideAt(x), yaw: n * 0.37, pitch: Math.sin(n * 0.9) * 0.9 })
      for (let step = 0; step < 3; step++) sim.step(1 / 60, FLOW * 3)
      if (n % 10 === 0) sim.disturb(x, zAt(x, 0), 0.6, 0.05)
      all.update(LATER, 30)
      some.update(LATER, 30, 0, eyes)
      const [every, drawn, whole, part] = [drawnBy(all), drawnBy(some), mapOf(all), mapOf(some)]
      for (const at of every) {
        if (!isInPicture(whole, at, eyes)) continue
        compared++
        if (!drawn.has(at)) expect.fail(`picture ${n}: water at ${at} is missing`)
        const [level, depth, alongX, alongZ] = [0, 1, 2, 3].map((k) => Math.abs(whole[at * 4 + k]! - part[at * 4 + k]!))
        // How fast it flows is smoothed over some pictures, which begins anew where nobody has looked: a splash is seen there as it is.
        if (level! + depth! > 0 || alongX! + alongZ! > 0.6) expect.fail(`picture ${n}: water at ${at} is old: ${[level, depth, alongX, alongZ].join()}`)
      }
      saved += 1 - drawn.size / every.size
    }
    expect(compared).toBeGreaterThan(20_000)
    expect(saved / 60).toBeGreaterThan(0.55)
  })

  it('nothing is drawn for somebody who looks at the sky, and all of it at once for the next look down', () => {
    const { ground, sim, besideAt } = streamOf(40)
    const surface = surfaceOf(sim, ground)
    const at = besideAt(20)
    surface.update(LATER, 20, 0, eyesAt({ at, pitch: 1.3 }))
    expect(drawnBy(surface).size).toBe(0)
    expect(surface.mesh.visible).toBe(false)
    surface.update(AT_ONCE, 20, 0, eyesAt({ at, pitch: -0.4 }))
    expect(drawnBy(surface).size).toBeGreaterThan(300)
  })

  it('it is written no more often than before for somebody who looks around calmly', () => {
    const { ground, sim, besideAt } = streamOf(40)
    const surface = surfaceOf(sim, ground)
    const versions = new Set<number>()
    for (let n = 0; n < 60; n++) {
      surface.update(1 / 60, 20, 0, eyesAt({ at: besideAt(20 + n * 0.02), yaw: n * 0.03 }))
      versions.add(surface.texture.version)
    }
    expect(versions.size).toBeLessThanOrEqual(31)
  })

  it('a puddle that dried while nobody looked is gone from the map when somebody does', () => {
    const ground = new Ground({ minX: 0, maxX: 20 })
    const { nx, nz, cell, minX, minZ } = ground
    const sim = new WaterSim({ nx, nz, cell, minX, minZ, bed: (x, z) => 1 - 0.2 * Math.max(0, 1 - (x - 10) ** 2 - (z + 6) ** 2) })
    const pools = new RainPools(sim, { isOutlet: (_, k) => k > nz - 5, catches: () => 1, isDug: () => false })
    const surface = surfaceOf(sim, ground, pools)
    const [toward, away] = [0, Math.PI].map((yaw) => eyesAt({ at: [10, 2.7, -2], yaw, pitch: -0.3 }))
    const wet = (): number => mapOf(surface).reduce((sum, depth, n) => (n % 4 === 1 && depth > 0 ? sum + 1 : sum), 0)
    pools.update(1 / 60, 10, 0.05)
    surface.update(LATER, 10, 0, toward)
    expect(wet()).toBeGreaterThan(100)
    for (let t = 0; t < 200; t += 0.25) pools.update(0.25, 10, 0)
    surface.update(LATER, 10, 0, away)
    expect(surface.mesh.visible).toBe(false)
    surface.update(LATER, 10, 0, toward)
    expect(wet()).toBe(0)
    expect(drawnBy(surface).size).toBe(0)
  })

  it('the list of its triangles goes to the graphics card only when it has changed', () => {
    const { ground, sim, besideAt } = streamOf(30)
    const surface = surfaceOf(sim, ground)
    const eyes = eyesAt({ at: besideAt(15), pitch: -0.5 })
    const versionNow = (): number => {
      surface.update(LATER, 15, 0, eyes)
      return surface.mesh.geometry.index!.version
    }
    const before = versionNow()
    expect(versionNow()).toBe(before)
    // Water on the dry bank is new.
    sim.addWater(sim.indexAt(15, zAt(15, -2)), 0.05)
    sim.disturb(15, zAt(15, -2), 0.3, 0.001)
    expect(versionNow()).toBeGreaterThan(before)
  })
})
