import { beforeAll, describe, expect, it } from 'vitest'
import { loadRapier, type Item } from '../src/physics/physicsWorld'
import { TestRelay, together, walker, type Walker } from './roomRelay'

beforeAll(loadRapier)

const distance = (a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }): number => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)
const THROW = { x: 0, y: 0, z: 0 }

/** Two who take the same thing at the same moment, over a bad line: the slower one goes on with it for a while before they hear of the other. */
describe('somebody else was faster', () => {
  let relay: TestRelay
  let first: Walker
  let second: Walker
  const used = new Set<number>()
  const unheard = (seconds: number): void => { for (let t = 0; t < seconds; t += 1 / 60) for (const each of [first, second]) each.step() }
  const rockNearby = (): Item => {
    const { physics, player } = first.sim
    const rock = [...physics.nearby].filter(({ id, kind, mass, body }) => kind === 'rock' && mass < 4 && body.isEnabled() && !used.has(id))
      .sort((a, b) => distance(a.body.translation(), player.feet) - distance(b.body.translation(), player.feet))[0]!
    used.add(rock.id)
    return rock
  }

  beforeAll(() => {
    relay = new TestRelay()
    first = walker({}, 3)
    second = walker({}, 5)
    first.enter(relay, { build: 'test', key: null, create: true })
    relay.deliver()
    second.enter(relay)
    relay.deliver()
    together(relay, [first, second], 0.5)
  }, 120_000)

  /** What the slower one does with the thing before they hear of it. */
  const lose = (happens: (gear: Walker['sim']['gear']) => void): void => {
    const rock = rockNearby()
    const { x, y, z } = rock.body.translation()
    for (const { sim } of [first, second]) {
      sim.player.teleport(x, z + 0.7)
      expect(sim.gear.hands.take(rock.id, { x, y, z })).toBe('held')
    }
    happens(second.sim.gear)
    relay.deliver()
    together(relay, [first, second], 0.6)
    const theirs = second.sim.physics.items.get(rock.id)!
    expect(first.sim.hands.item).toBe(rock)
    expect(second.sim.physics.carrierOf(rock.id)).toBe(first.shared.player)
    expect(theirs.body.isEnabled()).toBe(true)
    expect(distance(theirs.body.translation(), rock.body.translation())).toBeLessThan(0.03)
    expect(second.sim.hands.things).toEqual([])
    expect(second.sim.gear.backpack.slots.every((slot) => slot === null)).toBe(true)
    expect(second.shared.ledger).toEqual(first.shared.ledger)
    // Both hands are free for something else.
    expect(second.sim.hands.canCollect).toBe(true)
    first.sim.gear.putDown()
    together(relay, [first, second], 3.5)
    expect(theirs.body.isDynamic()).toBe(true)
    expect(distance(theirs.body.translation(), rock.body.translation())).toBeLessThan(0.05)
  }

  it('while the hand still reaches for the thing', () => { lose(() => unheard(0.1)) })
  it('when it holds the thing already', () => { lose(() => unheard(1.3)) })
  it('while it brings the thing to the backpack', () => { lose((gear) => { unheard(1.3); gear.stowHeld(); unheard(0.15) }) })
  it('when the thing is in the backpack', () => { lose((gear) => { unheard(1.3); gear.stowHeld(); unheard(1.2) }) })
  it('while it takes the thing out again', () => { lose((gear) => { unheard(1.3); gear.stowHeld(); unheard(1.2); gear.selectSlot(0); unheard(0.15) }) })
  it('while it draws back for a throw', () => { lose((gear) => { unheard(1.3); gear.primaryStart(); unheard(0.5) }) })
  it('while it throws the thing', () => { lose((gear) => { unheard(1.3); gear.primaryStart(); unheard(0.8); gear.primaryEnd(THROW); unheard(0.05) }) })
  it('when the thing has been thrown', () => { lose((gear) => { unheard(1.3); gear.primaryStart(); unheard(0.8); gear.primaryEnd(THROW); unheard(0.6) }) })
})
