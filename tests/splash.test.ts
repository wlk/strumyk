import { beforeAll, describe, expect, it } from 'vitest'
import { STEP } from '../src/physics/physicsWorld'
import { zAt } from '../src/world/stream'
import { ofType, startSession, type Session } from './session'

let session: Session

/** A rock that comes down on another one throws up little water, metres. */
const FREE = 0.45

/** The deepest water within a few steps of the player in which nothing lies, apart from the rock that falls. */
const pool = (falling: number) => {
  const { sim } = session
  const { feet } = sim.player
  const lying = [...sim.physics.items.values()].filter(({ id }) => id !== falling).map(({ body }) => body.translation())
  const places = Array.from({ length: 30 }, (_, i) => feet.x - 3 + i * 0.2).flatMap((x) => Array.from({ length: 30 }, (_, k) => ({ x, z: zAt(x, -1.5 + k * 0.1) })))
    .filter((at) => lying.every(({ x, z }) => Math.hypot(x - at.x, z - at.z) > FREE))
  return places.reduce((best, at) => (sim.water.sim.depthAt(at.x, at.z) > sim.water.sim.depthAt(best.x, best.z) ? at : best))
}

/** Lets a heavy rock fall into the stream and returns what the splash threw up. */
const plunge = (speed: number) => {
  const { sim, run } = session
  const rock = [...sim.physics.items.values()].filter((item) => item.kind === 'rock' && item.body.isEnabled()).sort((a, b) => b.mass - a.mass)[0]!
  const { x, z } = pool(rock.id)
  rock.body.setTranslation({ x, y: sim.water.sim.surfaceAt(x, z)! + 0.6, z }, true)
  rock.body.setLinvel({ x: 0, y: -speed, z: 0 }, true)
  const splash = ofType(run(0.5), 'splash').find(({ itemId }) => itemId === rock.id)
  return { splash: splash!, x, z }
}

/** Time passes for what a splash left behind, and for nothing else: two minutes of the whole forest took longer than any other test. */
const settle = (seconds: number): void => {
  const { sim } = session
  for (let t = 0; t < seconds; t += STEP) {
    sim.wetMarks.update(sim.environment, STEP)
    sim.silt.update(STEP)
  }
}

describe('a rock that falls into the stream in dry summer weather', () => {
  beforeAll(async () => { session = await startSession({ season: 'summer', weather: 'clear' }) }, 60_000)

  it('throws up water that comes down on the stream and on its banks', () => {
    const { sim } = session
    const { splash, x, z } = plunge(6)
    expect(splash.drops.length).toBeGreaterThan(30)
    const [wet, dry] = [splash.drops.filter(({ inWater }) => inWater), splash.drops.filter(({ inWater }) => !inWater)]
    expect(wet.length).toBeGreaterThan(3)
    expect(dry.length).toBeGreaterThan(3)
    // The water leaves the stream where the rock went in, at the height of the surface.
    for (const drop of splash.drops) {
      expect(Math.hypot(drop.x - x, drop.z - z)).toBeLessThan(0.5)
      expect(drop.y).toBeGreaterThan(splash.position.y - 0.5)
    }
    for (const { landing } of dry) {
      expect(landing.y).toBeCloseTo(sim.ground.heightAt(landing.x, landing.z), 6)
      expect(Math.hypot(landing.x - x, landing.z - z)).toBeLessThan(6)
    }
    for (const { landing } of wet) expect(sim.water.sim.depthAt(landing.x, landing.z)).toBeGreaterThan(0)
  })

  it('leaves a wet mark wherever a drop reached dry ground, and only once it has landed', () => {
    const { sim, run } = session
    run(4)
    const before = sim.wetMarks.landed
    const { splash } = plunge(6)
    const dry = splash.drops.filter(({ inWater }) => !inWater)
    const last = Math.max(...dry.map(({ delay, flight }) => delay + flight))
    /** Drops with a mark exactly where they came down. */
    const marked = (): number => dry.filter(({ landing }) => sim.wetMarks.all.some((mark) => mark.x === landing.x && mark.z === landing.z)).length
    expect(marked()).toBeLessThan(dry.length)
    run(last + 0.2)
    expect(marked()).toBe(dry.length)
    // Some of them burst into more than one stain.
    expect(sim.wetMarks.landed - before).toBeGreaterThan(dry.length)
    for (const { landing } of dry) expect(sim.wetMarks.filmAt(landing.x, landing.z)).toBeGreaterThan(0)
    for (const { landing } of splash.drops.filter(({ inWater }) => inWater)) {
      expect(sim.wetMarks.all.some((mark) => mark.x === landing.x && mark.z === landing.z)).toBe(false)
    }
  })

  it('the marks get smaller and are gone before long', () => {
    const { sim, run } = session
    const wet = () => sim.wetMarks.all.reduce((sum, { x, z }) => sum + sim.wetMarks.filmAt(x, z), 0)
    const before = { marks: sim.wetMarks.all.length, wet: wet() }
    expect(before.marks).toBeGreaterThan(3)
    run(5)
    expect(wet()).toBeLessThan(before.wet * 0.9)
    settle(120)
    expect(sim.wetMarks.all).toHaveLength(0)
  })

  it('stirs up the bed: the water is muddy where the rock went in, and the stream takes the mud along', () => {
    const { sim, run } = session
    // What the rocks before this one stirred up has settled by now.
    expect(sim.silt.murky).toBe(false)
    const { x, z } = plunge(6)
    const muddy = sim.silt.at(x, z)
    expect(muddy).toBeGreaterThan(0.3)
    const downstream = (): number => Array.from({ length: 40 }, (_, n) => x + 0.6 + n * 0.25).reduce((most, at) => Math.max(most, sim.silt.at(at, zAt(at, 0))), 0)
    run(8)
    expect(downstream()).toBeGreaterThan(0.02)
    expect(sim.silt.at(x, z)).toBeLessThan(muddy * 0.8)
  })

  it('flat stones splash in shallow water as well, whatever side they come down on', () => {
    const { sim, run } = session
    const flat = [...sim.physics.items.values()].filter(({ kind, shape, mass, body }) => kind === 'rock' && shape.kind === 'rock' && mass < 5 && body.isEnabled() && shape.radii.y < Math.min(shape.radii.x, shape.radii.z) * 0.45).slice(0, 3)
    expect(flat).toHaveLength(3)
    const x = sim.player.feet.x + 1.5
    const z = zAt(x, 0)
    expect(sim.water.sim.depthAt(x, z)).toBeLessThan(0.12)
    for (const { id, body } of flat) for (const tilt of [0, 0.5, 1, 1.5]) {
      body.setTranslation({ x, y: sim.water.sim.surfaceAt(x, z)! + 0.5, z }, true)
      body.setRotation({ x: Math.sin(tilt / 2), y: 0, z: 0, w: Math.cos(tilt / 2) }, true)
      body.setLinvel({ x: 2, y: -6, z: 0 }, true)
      body.setAngvel({ x: 0, y: 0, z: 0 }, true)
      expect(ofType(run(0.15), 'splash').map(({ itemId }) => itemId), `stone ${id}, tilted by ${tilt}`).toContain(id)
      // Out of the water again, so that the next throw is a new one.
      body.setTranslation({ x, y: sim.water.sim.surfaceAt(x, z)! + 3, z }, true)
      run(0.05)
    }
  })
})
