import { beforeAll, describe, expect, it } from 'vitest'
import { distance } from '../src/core/math'
import type { SavedWalk } from '../src/game/savedWalk'
import type { Simulation } from '../src/game/simulation'
import { loadRapier } from '../src/physics/physicsWorld'
import { zAt } from '../src/world/stream'
import { at, reload, run, start, VIEW } from './savedWalks'

/** Metres along the stream: where the walk goes on, and a place too far away to exist by then. */
const [HERE, THERE] = [300, 180]
/** Seconds after which things have fallen down a bank or come to rest. */
const CALM = 6

/** Things that lay still when the walk was saved, and that are somewhere else now. */
const missing = (sim: Simulation, walk: SavedWalk, ids: ReadonlySet<number>): readonly string[] => walk.things
  .filter(({ id, awake, position }) => ids.has(id) && !awake && sim.physics.items.has(id) && distance(at(sim, id), position) > 0.05)
  .map(({ id }) => `${sim.physics.items.get(id)!.kind} ${id}`)

describe('a walk that goes on far away from what the player has seen', () => {
  let walk: SavedWalk
  let left: ReadonlySet<number>
  beforeAll(async () => {
    await loadRapier()
    const sim = start(2)
    sim.teleport(THERE, zAt(THERE, 5))
    run(sim, CALM)
    left = new Set([...sim.physics.nearby].filter(({ id }) => id !== sim.shovelId && Math.abs(at(sim, id).x - THERE) < 12).map(({ id }) => id))
    sim.physics.items.get(sim.shovelId)!.body.setBodyType(0, true)
    sim.physics.items.get(sim.shovelId)!.body.setTranslation({ x: THERE, y: sim.ground.heightAt(THERE, zAt(THERE, 6)) + 0.4, z: zAt(THERE, 6) }, true)
    run(sim, CALM)
    sim.teleport(HERE, zAt(HERE, 5))
    run(sim, 0.5)
    walk = sim.remember(VIEW)
  }, 120_000)

  it('has everything where it lay when the player jumps back there', () => {
    const sim = reload(walk)
    expect(sim.physics.items.has([...left][0]!)).toBe(false)
    sim.teleport(THERE, zAt(THERE, 5))
    run(sim, 1)
    expect(left.size).toBeGreaterThan(15)
    expect(missing(sim, walk, left)).toEqual([])
  })

  it('has everything where it lay when the player walks back there', () => {
    const sim = reload(walk)
    for (let x = HERE; x > THERE; x -= 1.5) {
      sim.player.teleport(x, zAt(x, 5))
      run(sim, 0.05)
    }
    run(sim, 1)
    expect(missing(sim, walk, left)).toEqual([])
  })

  it('has the shovel there as well', () => {
    const sim = reload(walk)
    const lay = at(sim, sim.shovelId)
    expect(Math.abs(lay.x - THERE)).toBeLessThan(2)
    sim.teleport(THERE, zAt(THERE, 5))
    run(sim, 2)
    expect(distance(at(sim, sim.shovelId), lay)).toBeLessThan(0.05)
  })

  it('does not lose what is touched there later', () => {
    const sim = reload(walk)
    sim.teleport(THERE, zAt(THERE, 5))
    run(sim, 0.5)
    for (const id of left) sim.physics.items.get(id)?.body.wakeUp()
    run(sim, 2)
    const sunk = [...left].filter((id) => { const { x, y, z } = at(sim, id); return y < sim.ground.heightAt(x, z) - 0.1 })
    expect(sunk).toEqual([])
  })
})
