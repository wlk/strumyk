import { beforeAll, describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS } from '../src/config/settings'
import type { Vec3 } from '../src/core/math'
import { gazeOf } from '../src/game/ownPosture'
import { belongingsOf, situationOf } from '../src/game/shell/situation'
import { listenerOf, soundscapeOf } from '../src/game/shell/soundscape'
import { Simulation } from '../src/game/simulation'
import { Watching } from '../src/game/systems/watching'
import { loadRapier, STEP } from '../src/physics/physicsWorld'
import { IDLE } from '../src/player/player'
import { createLayout } from '../src/world/layout'
import { TOWER } from '../src/world/site'
import { streamDistance, zAt } from '../src/world/stream'

/** One forest for all of these tests, which build on each other. */
const layout = createLayout(7)
let sim: Simulation
let view = { yaw: 0, pitch: -0.1 }
const wait = (seconds: number): void => {
  for (let t = 0; t < seconds; t += STEP) sim.step({ ...IDLE, yaw: view.yaw }, view.pitch)
  sim.takeEvents()
}
/** The eyes move when the head turns: a few rounds get close enough. */
const lookAt = ({ x, y, z }: Vec3): void => {
  for (let n = 0; n < 6; n++) {
    const { eye } = gazeOf(sim, view.yaw, view.pitch)
    const [dx, dy, dz] = [x - eye.x, y - eye.y, z - eye.z]
    view = { yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)) }
  }
}
/** Goes to the flattest place without anything else within reach, with a light rock just ahead, and looks at it. */
const meetRock = (): number => {
  const things = [...sim.physics.items.values()]
  const all = [...things.map(({ body }) => body.translation()), ...layout.trees]
  const { ground } = sim
  const slope = ({ x, z }: Pick<Vec3, 'x' | 'z'>): number =>
    Math.max(...[[0, -1], [-0.4, -0.6], [0.4, -0.6]].map(([dx, dz]) => Math.abs(ground.heightAt(x + dx!, z + dz!) - ground.heightAt(x, z))))
  const { x, z } = Array.from({ length: 400 }, (_, n) => ({ x: 12 + (n % 80) / 2, z: zAt(12 + (n % 80) / 2, 3 + n / 80) }))
    .filter((at) => all.every((other) => Math.hypot(other.x - at.x, other.z - at.z) > 1.8))
    .reduce((best, at) => (slope(at) < slope(best) ? at : best))
  const rock = things.find(({ kind, mass }) => kind === 'rock' && mass < 3)!
  sim.teleport(x, z)
  rock.body.setTranslation({ x, y: ground.heightAt(x, z - 0.6) + 0.1, z: z - 0.6 }, true)
  rock.body.setLinvel({ x: 0, y: 0, z: 0 }, true)
  wait(1)
  lookAt(rock.body.translation())
  wait(0.2)
  return rock.id
}

describe('what the player can do', () => {
  beforeAll(async () => {
    await loadRapier()
    sim = new Simulation(layout, DEFAULT_SETTINGS, { settleSeconds: 1, waterSeconds: 1 })
    wait(0.5)
  }, 60_000)

  it('changes with what lies ahead and with what is in the hand', () => {
    const id = meetRock()
    expect(situationOf(sim, view.yaw)).toMatchObject({ held: null, dragging: false, target: 'rock', canDig: false, hasSoil: false })
    sim.gear.use()
    wait(1.5)
    expect(situationOf(sim, view.yaw).held).toBe('rock')
    expect(belongingsOf(sim)).toMatchObject({ held: { id, kind: 'rock' } })
    expect(sim.gear.hands.item?.id).toBe(id)
    sim.gear.stowHeld()
    wait(1)
    expect(belongingsOf(sim)).toMatchObject({ held: null })
    expect(belongingsOf(sim).pack.slots.some((slot) => slot?.kind === 'rock')).toBe(true)
  })
})

describe('what the player hears', () => {
  it('is the stream, the closer the louder', () => {
    const { feet } = sim.player
    const here = soundscapeOf(sim, DEFAULT_SETTINGS, listenerOf(sim, 0.4))
    expect(here.listener).toEqual({ x: feet.x, z: feet.z, yaw: 0.4 })
    expect(here.streamSpeed).toBeGreaterThan(0.1)
    const side = Math.sign(streamDistance(feet.x, feet.z))
    sim.teleport(feet.x, feet.z + side * 3)
    const further = soundscapeOf(sim, DEFAULT_SETTINGS, listenerOf(sim, 0))
    expect(further.streamDistance - here.streamDistance).toBeCloseTo(3, 0)
    expect(further.streamSpeed).toBeCloseTo(here.streamSpeed, 1)
  })

  it('is the forest around a camera that flies, not around their feet', () => {
    const { feet } = sim.player
    const camera = { x: feet.x, z: feet.z + 9, yaw: 1 }
    const there = soundscapeOf(sim, DEFAULT_SETTINGS, camera)
    expect(there.listener).toEqual(camera)
    expect(Math.abs(there.streamDistance - soundscapeOf(sim, DEFAULT_SETTINGS, listenerOf(sim, 1)).streamDistance)).toBeGreaterThan(5)
  })

  it('is what the land is like there, what hangs in the trees and what flies', () => {
    const at = (x: number, distance: number, settings = DEFAULT_SETTINGS) => soundscapeOf(sim, settings, { x, z: zAt(x, distance), yaw: 0 })
    expect(at(-40, 2).land.walls).toBeGreaterThan(0.7)
    expect(at(220, 8).land.grass).toBeGreaterThan(0.7)
    expect(at(132, 7).land.stillWater).toBeLessThan(5)
    // Trees are wet in fog, which is what this forest began with.
    expect(at(60, 5).wetTrees).toBeGreaterThan(0.4)
    expect(at(60, 5, { ...DEFAULT_SETTINGS, season: 'summer', weather: 'clear' }).insects).toBe(1)
    expect(at(60, 5).insects).toBe(0)
  })

  it('falls on the hood only of somebody who walks under the open sky', () => {
    const { feet } = sim.player
    expect(soundscapeOf(sim, DEFAULT_SETTINGS, listenerOf(sim, 0))).toMatchObject({ onFoot: true, sky: 1 })
    sim.teleport(TOWER.x, TOWER.z)
    expect(soundscapeOf(sim, DEFAULT_SETTINGS, listenerOf(sim, 0)).sky).toBeLessThan(0.7)
    sim.get(Watching).watch({ x: feet.x, y: 5, z: feet.z, yaw: 0 })
    expect(soundscapeOf(sim, DEFAULT_SETTINGS, { x: feet.x, z: feet.z, yaw: 0 })).toMatchObject({ onFoot: false, sky: 1 })
    sim.get(Watching).watch(null)
  })
})
