import { beforeAll, describe, expect, it } from 'vitest'
import { distance } from '../src/core/math'
import { CLAIM_AFTER } from '../src/game/shared/things'
import type { Simulation } from '../src/game/simulation'
import { SpareStones } from '../src/game/systems/spareStones'
import { loadRapier, type Item } from '../src/physics/physicsWorld'
import { zAt } from '../src/world/stream'
import { isSpareStone } from '../src/world/thingNumbers'
import { TestRelay, together, walker, type Walker } from './roomRelay'

beforeAll(loadRapier)

const X = 72
const VIEW = { yaw: 0, pitch: -0.6 }
/** Stones in a heap still push each other a little after the last word about them. Nobody corrects less than this, metres. */
const SAME_PLACE = CLAIM_AFTER
/** No stone rolls for longer than this, seconds. */
const ROLLS = 20
const stonesIn = (sim: Simulation): readonly Item[] => [...sim.physics.items.values()].filter(({ id }) => isSpareStone(sim.layout, id))
const lyingIn = (sim: Simulation): readonly Item[] => stonesIn(sim).filter(({ body }) => body.isEnabled())
const ids = (items: readonly Item[]): readonly number[] => items.map(({ id }) => id).sort((a, b) => a - b)
const apart = (a: Simulation, b: Simulation, id: number): number => {
  const [p, q] = [a, b].map((sim) => sim.physics.items.get(id)!.body.translation()) as [{ x: number; y: number; z: number }, { x: number; y: number; z: number }]
  return distance(p, q)
}

describe('stones that somebody in a room asks for', () => {
  let relay: TestRelay
  let a: Walker
  let b: Walker
  const pass = (seconds: number, walkers: readonly Walker[] = [a, b]): void => together(relay, walkers, seconds)
  /** Until then the other sees a stone where it was a moment ago. */
  const untilTheyLie = (): void => {
    pass(2)
    for (let t = 0; t < ROLLS && ![a, b].every(({ sim }) => lyingIn(sim).every(({ body }) => body.isSleeping())); t += 0.5) pass(0.5)
  }

  beforeAll(() => {
    relay = new TestRelay()
    a = walker({}, 3)
    b = walker({}, 3)
    a.sim.teleport(X, zAt(X, 8))
    expect(a.enter(relay, { build: 'test', key: null, create: true })).toBe(true)
    relay.deliver()
    expect(b.enter(relay)).toBe(true)
    relay.deliver()
    pass(0.5)
  }, 120_000)

  it('lie in the same places for everybody', () => {
    expect(a.sim.get(SpareStones).give()).toBe('given')
    untilTheyLie()
    expect(lyingIn(a.sim).length).toBeGreaterThan(10)
    expect(ids(lyingIn(b.sim))).toEqual(ids(lyingIn(a.sim)))
    for (const { id, variant, scale } of lyingIn(a.sim)) {
      expect(apart(a.sim, b.sim, id), `${id}`).toBeLessThan(SAME_PLACE)
      expect(b.sim.physics.items.get(id)).toMatchObject({ variant, scale })
    }
  })

  it('are other stones for each of two who ask at the same moment', () => {
    const before = ids(stonesIn(a.sim))
    b.sim.player.teleport(X + 4, zAt(X + 4, 8))
    pass(0.4)
    expect([a, b].map(({ sim }) => sim.get(SpareStones).give())).toEqual(['given', 'given'])
    untilTheyLie()
    expect(ids(stonesIn(b.sim))).toEqual(ids(stonesIn(a.sim)))
    expect(stonesIn(a.sim).length).toBe(before.length * 3)
    for (const { id } of lyingIn(a.sim)) expect(apart(a.sim, b.sim, id), `${id}`).toBeLessThan(SAME_PLACE)
  })

  it('do not cost the one who asked their place in the forest of somebody whose tab is hidden', () => {
    const before = stonesIn(b.sim).length
    a.sim.teleport(X - 5, zAt(X - 5, 8))
    pass(0.4)
    // Nothing moves in a hidden tab, but all stones that roll are told about fifteen times a second.
    for (const way of [-0.9, 0, 0.9]) {
      a.step({ yaw: way })
      expect(a.sim.get(SpareStones).give()).toBe('given')
      for (let t = 0; t < 2.5; t += 1 / 60) {
        a.step({ yaw: way })
        b.hide(1 / 60)
        relay.deliver()
      }
    }
    expect(b.said).not.toContain('unheard')
    expect(b.shared.players).toContain(a.shared.player)
    untilTheyLie()
    expect(stonesIn(b.sim).length).toBeGreaterThan(before + 30)
    expect(ids(stonesIn(b.sim))).toEqual(ids(stonesIn(a.sim)))
  })

  it('are all there for somebody whose tab was hidden while a third one took one of them along', () => {
    const c = walker({}, 3)
    expect(c.enter(relay)).toBe(true)
    relay.deliver()
    pass(0.5, [a, b, c])
    a.sim.teleport(X - 14, zAt(X - 14, 8))
    c.sim.teleport(X - 17, zAt(X - 17, 8))
    pass(0.4, [a, b, c])
    const before = ids(stonesIn(a.sim))
    expect(a.sim.get(SpareStones).give()).toBe('given')
    const whileHidden = (seconds: number): void => {
      for (let t = 0; t < seconds; t += 1 / 60) {
        for (const each of [a, c]) each.step()
        b.hide(1 / 60)
        relay.deliver()
      }
    }
    whileHidden(1.2)
    const { id } = stonesIn(c.sim).find((stone) => !before.includes(stone.id) && stone.mass < 4)!
    c.sim.gear.resume({ pack: { slots: [[id], null, null, null, null, null, null, null], soil: 0 }, hand: null })
    whileHidden(0.4)
    expect(stonesIn(b.sim)).toHaveLength(before.length)
    pass(0.6, [a, b, c])
    expect(ids(stonesIn(b.sim))).toEqual(ids(stonesIn(a.sim)))
    expect(b.sim.physics.items.get(id)!.body.isEnabled()).toBe(false)
    c.leave()
    pass(1)
    expect(b.sim.physics.items.get(id)!.body.isEnabled()).toBe(true)
    expect(apart(a.sim, b.sim, id)).toBeLessThan(SAME_PLACE)
  })

  it('can be taken by the others', () => {
    const stone = lyingIn(b.sim).find(({ mass }) => mass < 4)!
    b.sim.gear.resume({ pack: { slots: [[stone.id], null, null, null, null, null, null, null], soil: 0 }, hand: null })
    pass(0.6)
    expect(a.sim.physics.items.get(stone.id)!.body.isEnabled()).toBe(false)
  })

  it('are there for somebody who comes later, also those in a backpack', () => {
    const c = walker({}, 3)
    expect(c.enter(relay)).toBe(true)
    relay.deliver()
    pass(0.5, [a, b, c])
    expect(c.said).toEqual(['arrived'])
    expect(ids(stonesIn(c.sim))).toEqual(ids(stonesIn(a.sim)))
    expect(ids(lyingIn(c.sim))).toEqual(ids(lyingIn(a.sim)))
    for (const { id } of lyingIn(a.sim)) expect(apart(a.sim, c.sim, id), `${id}`).toBeLessThan(SAME_PLACE)
    // They are part of the walk of everybody, not only of the one who asked.
    const saved = c.sim.remember(VIEW, c.shared.farThings).things.map(({ id }) => id)
    expect(saved).toEqual(expect.arrayContaining([...ids(lyingIn(a.sim))]))
    c.shared.leave()
  })

  it('are there for somebody who comes while they still fall', () => {
    a.sim.teleport(X + 9, zAt(X + 9, 8))
    pass(0.4)
    expect(a.sim.get(SpareStones).give()).toBe('given')
    pass(0.5)
    const d = walker({}, 3)
    expect(d.enter(relay)).toBe(true)
    relay.deliver()
    pass(6, [a, b, d])
    expect(d.said).toEqual(['arrived'])
    expect(ids(stonesIn(d.sim))).toEqual(ids(stonesIn(a.sim)))
    d.shared.leave()
  })

  it('cannot be made out of numbers that no stone has', () => {
    const count = b.sim.physics.items.size
    expect(b.sim.get(SpareStones).appear(5_000_00, { position: { x: X, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0, w: 1 } })).toBeNull()
    expect(b.sim.physics.items.size).toBe(count)
  })
})
