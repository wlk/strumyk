import { beforeAll, describe, expect, it } from 'vitest'
import { length, sub, vec3, type Vec3 } from '../src/core/math'
import { BirdsEye } from '../src/game/lookout/birdsEye'
import { cameraOn, SpotSearch } from '../src/game/lookout/spot'
import { worksAround } from '../src/game/lookout/works'
import { gazeOf } from '../src/game/ownPosture'
import { SpareStones } from '../src/game/systems/spareStones'
import { FILTER, STEP } from '../src/physics/physicsWorld'
import { halfWidth, zAt } from '../src/world/stream'
import { FOOTBRIDGE, JETTY } from '../src/world/structures'
import { seatsAround, seatSession, type SeatSession, type SeatSpot } from './seatSession'

/** Stretches of the stream with trunks, with boulders, at the bottom of the canyon, and on open ground. */
const PLACES = [8, 76, 212, 377, -372] as const
const LENS = { across: 1.13, up: 0.64 }

let scene: SeatSession
let spots: readonly SeatSpot[]
beforeAll(async () => {
  scene = await seatSession()
  spots = PLACES.flatMap((x) => seatsAround(scene.sim, x, { most: 2, step: 1.6 }))
}, 120_000)

/** Where nobody has to look for a trunk to sit down: along the stream, from its middle, metres, and the way they look there, radians. */
const HERE = [
  ['the end of the jetty', JETTY.x, JETTY.reach[1] - 0.4, Math.PI, 0],
  ['the footbridge', FOOTBRIDGE.x + 0.3, 0, -Math.PI / 2, 0],
  ['the bank', 58, halfWidth(58) + 0.8, 0, -0.6],
] as const

const searchFrom = (): SpotSearch => {
  const { physics, ground, player } = scene.sim
  const { eye } = gazeOf(scene.sim, scene.look.yaw, scene.look.pitch)
  return new SpotSearch({ physics, groundAt: (x, z) => ground.heightAt(x, z) }, { eye, feet: player.feet, yaw: scene.look.yaw, works: worksAround(scene.sim, player.feet) }, LENS)
}

describe('the view from above in the real forest', () => {
  /** Sits down there, and looks for a place from where nothing hides the player. */
  const expectPlaceOver = (where: string): void => {
    scene.sitting.switch()
    scene.go(2.5)
    expect(scene.sitting.isSitting, where).toBe(true)
    const [{ physics, ground }, search] = [scene.sim, searchFrom()]
    while (!search.isDone) search.step()
    const camera = cameraOn(search.found!)
    expect(camera.y - ground.heightAt(camera.x, camera.z), where).toBeGreaterThan(3.9)
    const way = sub(scene.sim.player.eye(), camera)
    const hit = physics.castRay(camera, vec3(way.x / length(way), way.y / length(way), way.z / length(way)), length(way) - 0.4, FILTER.world, ({ radius }) => radius < 0.05)
    expect(hit, where).toBeNull()
  }

  it('finds a place over every seat, from where nothing hides the player', () => {
    let found = 0
    for (const spot of spots) {
      scene.standBefore(spot)
      // Some of these seats stand in the water.
      if (!scene.sitting.canSit) continue
      expectPlaceOver(JSON.stringify(spot.at))
      found++
    }
    expect(found).toBeGreaterThan(5)
  })

  it.each(HERE)('finds one over whoever sits on %s', (where, x, distance, yaw, pitch) => {
    scene.standOn(x, zAt(x, distance), yaw, pitch)
    expectPlaceOver(where)
  })

  it('comes to somebody who sits there, and goes when they stand up', () => {
    const eyes = new BirdsEye()
    scene.sit(spots.find(({ at }) => at.x > 60 && at.x < 100)!, 0.1)
    const { sim, look, sitting } = scene
    const see = (): void => {
      const sits = !sim.player.isRising && (sim.player.seatAt()?.share ?? 0) > 0.98
      eyes.step({ sits, playing: true, ready: true, gaze: gazeOf(sim, look.yaw, look.pitch) }, searchFrom)
    }
    // Nothing changes around somebody who sits there, only the time passes.
    const sitFor = (seconds: number): void => { for (let t = 0; t < seconds; t += STEP) see() }
    scene.go(3, {}, see)
    sitFor(11)
    expect(eyes.on).toBe(false)
    sitFor(14)
    const gaze = gazeOf(sim, look.yaw, look.pitch)
    expect(eyes.cameraAt(1, gaze)!.camera.y - gaze.eye.y).toBeGreaterThan(4)
    sitting.switch()
    scene.go(3, {}, see)
    expect(eyes.cameraAt(1, gazeOf(sim, look.yaw, look.pitch))).toBeNull()
  })
})

describe('what the player has changed around them', () => {
  const near = (works: readonly Vec3[], x: number, z: number): boolean => works.some((work) => Math.hypot(work.x - x, work.z - z) < 1.2)

  it('is nothing in an untouched forest', () => {
    for (const { at } of spots) expect(worksAround(scene.sim, at).length, JSON.stringify(at)).toBe(0)
  })

  it('is ground that was dug or heaped up, and stones that were put there', () => {
    const { sim } = scene
    sim.teleport(236, zAt(236, 3))
    scene.go(0.5)
    sim.ground.heap(239, zAt(239, 3.5), 0.4)
    for (let n = 0; n < 3; n++) sim.ground.dig(233, zAt(233, 5))
    scene.look.yaw = 0
    scene.look.pitch = -0.6
    expect(sim.get(SpareStones).give()).not.toBeNull()
    scene.go(1)
    const works = worksAround(sim, sim.player.feet)
    expect(near(works, 239, zAt(239, 3.5))).toBe(true)
    expect(near(works, 233, zAt(233, 5))).toBe(true)
    const stones = [...sim.physics.items.values()].filter(({ id }) => id > sim.shovelId).map(({ body }) => body.translation())
    expect(stones.length).toBeGreaterThan(3)
    for (const { x, z } of stones) expect(near(works, x, z)).toBe(true)
    // Somewhere else nobody hears of them.
    expect(worksAround(sim, vec3(200, 0, 0))).toEqual([])
  })
})
