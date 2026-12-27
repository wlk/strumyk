import { beforeAll, describe, expect, it } from 'vitest'
import { loadRapier } from '../src/physics/physicsWorld'
import { lookOf } from '../src/player/look'
import { TestRelay, together, walker, type Walker } from './roomRelay'

beforeAll(loadRapier)

describe('walkers who know each other by name', () => {
  let relay: TestRelay
  let a: Walker
  let b: Walker
  let c: Walker
  const pass = (seconds: number, walkers: readonly Walker[] = [a, b]): void => together(relay, walkers, seconds)
  /** What one walker calls another, and what they see them wear. */
  const nameFor = (one: Walker, other: Walker): string => one.sim.companions.nameOf(other.shared.player)
  const lookFor = (one: Walker, other: Walker) => one.sim.companions.lookOf(other.shared.player)

  beforeAll(() => {
    relay = new TestRelay()
    a = walker({ name: 'Anna' }, 3)
    b = walker({ name: 'Bob' }, 5)
    a.enter(relay, { build: 'test', key: null, create: true })
    relay.deliver()
    b.enter(relay)
    relay.deliver()
    pass(0.5)
  }, 120_000)

  it('each knows the name of the other, whoever was there first', () => {
    expect(nameFor(a, b)).toBe('Bob')
    expect(nameFor(b, a)).toBe('Anna')
  })

  it('each sees the other in what the other wears', () => {
    expect(a.sim.companions.ownLook).toEqual(lookOf('Anna'))
    expect(lookFor(b, a)).toEqual(a.sim.companions.ownLook)
    expect(lookFor(a, b)).toEqual(b.sim.companions.ownLook)
    expect(lookFor(a, b).jacket).not.toBe(a.sim.companions.ownLook.jacket)
  })

  it('a new name is heard by the other, and changes what they wear for both', () => {
    b.rename('Robert')
    pass(0.2)
    expect(nameFor(a, b)).toBe('Robert')
    expect(lookFor(a, b)).toEqual(b.sim.companions.ownLook)
  })

  it('two of the same name wear different jackets, and both computers agree which', () => {
    b.rename('Anna')
    pass(0.2)
    expect(nameFor(a, b)).toBe('Anna')
    // The lower number keeps the jacket of the name. Here that is who opened the room.
    expect(a.sim.companions.ownLook).toEqual(lookOf('Anna'))
    expect(b.sim.companions.ownLook.jacket).not.toBe(lookOf('Anna').jacket)
    expect(lookFor(a, b)).toEqual(b.sim.companions.ownLook)
    expect(lookFor(b, a)).toEqual(a.sim.companions.ownLook)
    b.rename('Bob')
    pass(0.2)
  })

  it('somebody who comes later learns the names of all, and all learn theirs', () => {
    c = walker({ name: 'Cleo' }, 7)
    c.enter(relay)
    relay.deliver()
    pass(1, [a, b, c])
    expect(c.said).toContain('arrived')
    expect([nameFor(c, a), nameFor(c, b)]).toEqual(['Anna', 'Bob'])
    expect([nameFor(a, c), nameFor(b, c)]).toEqual(['Cleo', 'Cleo'])
    for (const one of [a, b]) expect(lookFor(one, c)).toEqual(c.sim.companions.ownLook)
  })

  it('whoever leaves takes their name along: the next one with their number is somebody else', () => {
    const number = c.shared.player
    c.leave()
    pass(0.3)
    expect(a.sim.companions.nameOf(number)).toBe('')
    const nameless = walker({}, 9)
    nameless.enter(relay)
    relay.deliver()
    pass(1, [a, b, nameless])
    expect(nameless.shared.player).toBe(number)
    expect(nameFor(a, nameless)).toBe('')
    // Without a name they are seen all the same, and not in a jacket that is taken.
    expect(lookFor(a, nameless)).toEqual(nameless.sim.companions.ownLook)
    expect([a, b].map((one) => one.sim.companions.ownLook.jacket)).not.toContain(lookFor(a, nameless).jacket)
    nameless.leave()
    pass(0.3)
  })

  it('alone again, a walker wears what their name gives them', () => {
    b.rename('Anna')
    pass(0.2)
    b.leave()
    pass(0.3, [a])
    expect(b.sim.companions.ownLook).toEqual(lookOf('Anna'))
    expect(nameFor(a, b)).toBe('')
  })

  it('whoever comes into a room again says again what they are called', () => {
    b.enter(relay)
    relay.deliver()
    pass(1)
    expect(b.said.filter((word) => word === 'arrived')).toHaveLength(2)
    expect(nameFor(a, b)).toBe('Anna')
    expect(nameFor(b, a)).toBe('Anna')
    expect(lookFor(a, b)).toEqual(b.sim.companions.ownLook)
  })
})
