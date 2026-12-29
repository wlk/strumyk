import { beforeAll, describe, expect, it } from 'vitest'
import { distance } from '../src/core/math'
import type { Simulation } from '../src/game/simulation'
import { loadRapier, STEP } from '../src/physics/physicsWorld'
import { countOf } from '../src/player/backpack'
import { IDLE } from '../src/player/player'
import { placeIn, TOWER } from '../src/world/site'
import { zAt } from '../src/world/stream'
import { SITE_LEVEL } from '../src/world/terrain'
import { at, buildDam, DAM, level, reload, run, start, thing, VIEW } from './savedWalks'

describe('places the player has not come back to yet', () => {
  beforeAll(loadRapier)

  it('keep their things, soil and water through several reloads', () => {
    const first = start()
    const rock = [...first.physics.items.values()].find(({ kind }) => kind === 'rock')!
    first.teleport(DAM, zAt(DAM, 4))
    const free = buildDam(first)
    rock.body.setTranslation({ x: 74, y: first.ground.heightAt(74, zAt(74, 5)) + 0.3, z: zAt(74, 5) }, true)
    run(first, 6)
    const [place, high] = [at(first, rock.id), level(first, DAM - 1.5)]
    expect(high).toBeGreaterThan(free + 0.06)
    first.teleport(400, zAt(400, 4))
    run(first, 0.5)
    const second = reload(first.remember(VIEW))
    expect(second.physics.items.has(rock.id), 'too far away').toBe(false)
    const third = reload(second.remember(VIEW))
    third.teleport(DAM, zAt(DAM, 4))
    expect(distance(at(third, rock.id), place)).toBeLessThan(0.05)
    expect(third.ground.changeAt(DAM, zAt(DAM, 0))).toBeCloseTo(first.ground.changeAt(DAM, zAt(DAM, 0)), 2)
    expect(Math.abs(level(third, DAM - 1.5) - high)).toBeLessThan(0.03)
  }, 180_000)
})

/** Lay a thing in front of the player, uphill so that it stays there, and look at it. */
const present = (sim: Simulation, kind: 'rock' | 'stick', skip: readonly number[] = []): { readonly id: number; readonly look: (seconds: number) => void } => {
  const { feet } = sim.player
  const { id, body } = [...sim.physics.items.values()].find((item) => item.kind === kind && item.mass < 6 && !skip.includes(item.id) && item.body.isDynamic())!
  body.setTranslation({ x: feet.x, y: feet.y + 0.4, z: feet.z - 0.8 }, true)
  run(sim, 1)
  const look = (seconds: number): void => {
    const [{ x, y, z }, eye] = [at(sim, id), sim.player.eye()]
    const [yaw, pitch] = [Math.atan2(eye.x - x, eye.z - z), Math.atan2(y - eye.y, Math.hypot(x - eye.x, z - eye.z))]
    for (let t = 0; t < seconds; t += STEP) sim.step({ ...IDLE, yaw }, pitch)
  }
  look(0.1)
  return { id, look }
}

describe('awkward moments to stop', () => {
  let sim: Simulation
  beforeAll(async () => {
    await loadRapier()
    sim = start(3)
  }, 60_000)

  it('an untouched shovel stays in its hiding place', () => {
    const next = reload(sim.remember(VIEW))
    expect(distance(at(next, next.shovelId), at(sim, sim.shovelId))).toBeLessThan(0.001)
    expect(thing(next, next.shovelId).body.isFixed()).toBe(true)
  })

  it('in the middle of a jump: back to where the feet were', () => {
    run(sim, 0.5)
    const { feet } = sim.player
    sim.step({ ...IDLE, jump: true }, 0)
    run(sim, 0.15)
    expect(sim.player.feet.y).toBeGreaterThan(feet.y + 0.2)
    expect(distance(sim.remember(VIEW).player, feet)).toBeLessThan(0.1)
    run(sim, 1)
  })

  it('up in the tower, and not on the ground below it', () => {
    const [x, z] = placeIn(TOWER, 0.9, -1.9)
    const y = SITE_LEVEL + TOWER.floors[2]
    const next = reload({ ...sim.remember(VIEW), player: { x, y, z, ...VIEW, crouching: false } })
    run(next, 1)
    expect(next.player.feet.y).toBeCloseTo(y, 1)
  })

  it('crouching, and gets up only where there is room', () => {
    run(sim, 0.5, { crouch: true })
    const next = reload(sim.remember(VIEW))
    expect(next.player.isCrouching).toBe(true)
    run(next, 0.5)
    expect(next.player.isCrouching).toBe(false)
  })

  it('while a branch is dragged: it lies there', () => {
    const branch = [...sim.physics.items.values()].find(({ kind }) => kind === 'branch')!
    sim.gear.hands.take(branch.id, at(sim, branch.id))
    const walk = sim.remember(VIEW)
    expect(walk.hand).toBeNull()
    expect(walk.things.map(({ id }) => id)).toContain(branch.id)
    sim.gear.putDown()
  })

  it('while a hand is still on its way to a thing: it is in the hand then, and nowhere else', () => {
    const { id, look } = present(sim, 'rock')
    sim.gear.use()
    look(0.1)
    expect(sim.hands.item?.id).toBe(id)
    expect(thing(sim, id).body.isDynamic(), 'it still lies there').toBe(true)
    const walk = sim.remember(VIEW)
    expect(walk.things.map((lying) => lying.id)).not.toContain(id)
    const next = reload(walk)
    run(next, 1.5)
    expect(next.hands.item?.id).toBe(id)
    expect(next.hands.isReady).toBe(true)
    expect(distance(at(next, id), next.player.eye())).toBeLessThan(0.9)
    look(1.5)
  })

  it('while the other hand is on its way to the next one: that is in the backpack', () => {
    const held = sim.hands.item!.id
    const { id, look } = present(sim, 'stick', [held])
    sim.gear.use()
    look(0.1)
    expect(thing(sim, id).body.isDynamic(), 'it still lies there').toBe(true)
    const next = reload(sim.remember(VIEW))
    expect(next.hands.item?.id).toBe(held)
    expect(countOf(next.gear.backpack, 'stick')).toBe(1)
    expect(thing(next, id).body.isEnabled()).toBe(false)
    look(1.5)
  })

  it('while a hand is about to let go of a throw: the thing falls from there', () => {
    const id = sim.hands.item!.id
    const from = at(sim, id)
    sim.gear.primaryStart()
    run(sim, 0.5)
    sim.gear.primaryEnd({ x: 0, y: 0, z: 0 })
    run(sim, 0.05)
    expect(sim.hands.work.launch).not.toBeNull()
    const next = reload(sim.remember(VIEW))
    expect(next.hands.item).toBeNull()
    expect(distance(at(next, id), from)).toBeLessThan(1)
    run(next, 1.5)
    expect(at(next, id).y).toBeLessThan(from.y - 0.5)
    run(sim, 1)
  })

  it('a thing in the air falls on, it does not hang there', () => {
    const rock = [...sim.physics.items.values()].find(({ kind }) => kind === 'rock')!
    const { feet } = sim.player
    rock.body.setTranslation({ x: feet.x + 1, y: feet.y + 3, z: feet.z }, true)
    run(sim, 0.05)
    const next = reload(sim.remember(VIEW))
    run(next, 1.5)
    expect(at(next, rock.id).y).toBeLessThan(feet.y + 2)
  })
})
