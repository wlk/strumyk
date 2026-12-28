import { beforeAll, describe, expect, it } from 'vitest'
import type { Around } from '../src/audio/surroundings/around'
import { MURMURS } from '../src/audio/surroundings/murmurs'
import { DEFAULT_SETTINGS, type Settings } from '../src/config/settings'
import { vec3, type Vec3 } from '../src/core/math'
import { listenerOf, soundscapeOf } from '../src/game/shell/soundscape'
import type { Simulation } from '../src/game/simulation'
import { Boots } from '../src/game/systems/boots'
import { Building } from '../src/game/systems/building'
import { Environment } from '../src/game/systems/environment'
import type { SoilAction } from '../src/game/gear'
import { Rainwater } from '../src/game/systems/rainwater'
import { STEP } from '../src/physics/physicsWorld'
import { lumpKey } from '../src/world/daub'
import { halfWidth, zAt } from '../src/world/stream'
import { ofType, startSession, type Session } from './session'

/** A place beside the stream where the ground is level and high: a hole there gets only the rain that falls into it. And one in a flat hollow, 3 m wide, where rain comes together from all sides. */
const HERE = { x: 4, z: -7 } as const
const BASIN = { x: 14, z: -6.5 } as const
/** The pool of the floodplain, deeper than the height at which soil still counts as lying on the bed. */
const DEEP = 60
const RAIN: Partial<Settings> = { season: 'summer', weather: 'rain', intensity: 1 }

type Spot = Pick<Vec3, 'x' | 'z'>
let session: Session
let sim: Simulation

const daub = () => sim.get(Building).daub
/** A flat roof of mud so high above the ground, somewhat larger than a hole. Nobody asks what holds it as long as nothing changes beside it. */
const cover = ({ x, z }: Spot, up: number): void => {
  const y = sim.ground.heightAt(x, z) + up
  const places = [-0.75, -0.5, -0.25, 0, 0.25, 0.5, 0.75].flatMap((dx) => [-0.5, -0.25, 0, 0.25, 0.5].map((dz) => vec3(x + dx, y, z + dz)))
  daub().apply(places.map((at) => ({ at, out: vec3(0, 1, 0), volume: 0.03 })), 'before')
}
const takeAway = (): void => { for (const lump of [...daub().all]) daub().take(lumpKey(lump), lump.volume) }
const dig = ({ x, z }: Spot): void => { for (const dx of [-0.3, 0, 0.3]) for (let n = 0; n < 3; n++) sim.ground.dig(x + dx, z) }
const deepest = ({ x, z }: Spot): number => {
  let most = 0
  for (let dx = -0.8; dx <= 0.8; dx += 0.1) for (let dz = -0.8; dz <= 0.8; dz += 0.1) most = Math.max(most, sim.water.sim.depthAt(x + dx, z + dz))
  return most
}
/** Only weather and rain go on for so long: minutes of the whole forest would take minutes. */
const weather = (patch: Partial<Settings>, seconds: number): void => {
  sim.configure({ ...DEFAULT_SETTINGS, weatherChanges: false, ...patch })
  for (let t = 0; t < seconds; t += STEP) {
    sim.get(Environment).step()
    sim.get(Rainwater).step()
  }
}

describe('a roof of mud', () => {
  beforeAll(async () => {
    session = await startSession({ season: 'summer', weather: 'clear' })
    sim = session.sim
    sim.player.teleport(HERE.x + 1, HERE.z)
    session.run(0.2)
  }, 60_000)

  it('keeps the rain out of a hole below it, until the roof is gone', () => {
    dig(HERE)
    cover(HERE, 1.3)
    weather(RAIN, 60)
    expect(deepest(HERE)).toBe(0)
    takeAway()
    weather(RAIN, 60)
    expect(deepest(HERE)).toBeGreaterThan(0.05)
    // And the water that is there already seeps away below a new one.
    cover(HERE, 1.3)
    weather(RAIN, 240)
    expect(deepest(HERE)).toBeLessThan(0.02)
    takeAway()
  })

  it('keeps out only what falls on it: the rest runs down to the hole', () => {
    dig(BASIN)
    cover(BASIN, 1.3)
    weather(RAIN, 90)
    const below = deepest(BASIN)
    expect(below).toBeGreaterThan(0.05)
    takeAway()
    weather(RAIN, 90)
    expect(deepest(BASIN)).toBeGreaterThan(below + 0.01)
  })

  it('keeps it off boots and prints as well', () => {
    const open = { x: 20, z: -6.5 }
    const under = { x: 22, z: -6.5 }
    cover(under, 2.4)
    sim.configure({ ...DEFAULT_SETTINGS, weatherChanges: false, ...RAIN })
    sim.settleEnvironment()
    const lost = ({ x, z }: Spot): { readonly boots: number; readonly print: number } => {
      sim.player.teleport(x, z)
      session.run(0.3)
      const number = sim.marks.total
      sim.marks.add({ x: x + 0.3, z, yaw: 0, side: 'left', on: null }, { snow: 0, earth: 0.9, leaves: 0, mud: 0.9 })
      const before = sim.get(Boots).dirt.boots
      session.run(12)
      const print = sim.marks.slots[number]!
      return { boots: before - sim.get(Boots).dirt.boots, print: 0.9 - print.mud }
    }
    const [wet, dry] = [lost(open), lost(under)]
    expect(wet.print).toBeGreaterThan(0.03)
    expect(wet.boots).toBeGreaterThan(0.003)
    expect(dry.print).toBe(0)
    expect(dry.boots).toBe(0)
    takeAway()
  }, 60_000)
})

describe('the sound of rain', () => {
  it('is duller below a roof of mud, and no drop falls on the hood', () => {
    const [open, under] = [{ x: 20, z: -6.5 }, { x: 22, z: -6.5 }]
    cover(under, 2.1)
    sim.configure({ ...DEFAULT_SETTINGS, weatherChanges: false, ...RAIN })
    sim.settleEnvironment()
    const heardAt = ({ x, z }: Spot): readonly number[] => {
      sim.player.teleport(x, z)
      session.run(0.3)
      const around: Around = { ...soundscapeOf(sim, { ...DEFAULT_SETTINGS, ...RAIN }, listenerOf(sim, 0)), gust: 0, near: 0, speed: 0, lively: 0, crowns: 0 }
      return [MURMURS.rain.level(around), MURMURS.rainOnHood.level(around)]
    }
    const [[rain, hood], [below, none]] = [heardAt(open), heardAt(under)] as [[number, number], [number, number]]
    expect(hood).toBeGreaterThan(0.01)
    expect(none).toBe(0)
    expect(below).toBeLessThan(rain * 0.7)
    expect(below).toBeGreaterThan(rain * 0.3)
    takeAway()
  })
})

describe('mud that somebody threw', () => {
  it('squelches below the boots and sticks to them', () => {
    const [x, z] = [24, -6.5]
    const y = sim.ground.heightAt(x, z)
    const lumps = [0, 0.3, 0.6, 0.9, 1.2].flatMap((dx) => [-0.25, 0, 0.25].map((dz) => ({ at: vec3(x + dx, y + 0.03, z + dz), out: vec3(0, 1, 0), volume: 0.03 })))
    daub().apply(lumps, 'before')
    sim.configure({ ...DEFAULT_SETTINGS, weatherChanges: false, season: 'summer', weather: 'clear' })
    sim.settleEnvironment()
    sim.player.teleport(x - 0.7, z)
    session.run(0.3)
    const before = sim.get(Boots).dirt.boots
    const steps = ofType(session.run(1.4, { forward: 1, yaw: -Math.PI / 2 }), 'step')
    expect(steps.filter(({ surface }) => surface === 'mud').length).toBeGreaterThan(0)
    expect(sim.get(Boots).dirt.boots).toBeGreaterThan(before + 0.03)
    takeAway()
  })

  it('clouds the stream where it meets the water, and not where it hangs above it', () => {
    const { silt, water } = sim
    const settle = (): void => { for (let t = 0; t < 240 && silt.murky; t += 1 / 15) silt.update(1 / 15) }
    const x = DEEP
    const places = Array.from({ length: 21 }, (_, n) => zAt(x, ((n - 10) / 10) * halfWidth(x)))
    const z = places.reduce((best, place) => (water.sim.depthAt(x, place) > water.sim.depthAt(x, best) ? place : best))
    const surface = water.sim.surfaceAt(x, z)!
    const cloudAfter = (action: SoilAction, y: number): number => {
      settle()
      sim.hear({ type: 'soil', action, position: vec3(x, y, z), volume: 0.012 })
      return silt.at(x, z)
    }
    for (const action of ['daub', 'scrape'] as const) {
      expect(cloudAfter(action, surface - 0.02), action).toBeGreaterThan(0.2)
      expect(cloudAfter(action, surface + 0.5), action).toBe(0)
    }
    // What breaks off falls down, from wherever it was.
    expect(cloudAfter('crumble', surface + 0.9)).toBeGreaterThan(0.6)
  })
})
