import { beforeAll, describe, expect, it } from 'vitest'
import type { Simulation } from '../src/game/simulation'
import { MOST_AT_ONCE } from '../src/game/shared/things'
import { encode, parseAll, together as inFrames, type Message } from '../src/game/shared/messages'
import type { RoomEvents } from '../src/net/room'
import { loadRapier, type Item } from '../src/physics/physicsWorld'
import { zAt } from '../src/world/stream'
import { countOfThings, isSpareStone, spareStones } from '../src/world/thingNumbers'
import { TestRelay, together, walker, type Seat, type Walker } from './roomRelay'

beforeAll(loadRapier)

const distance = (a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }): number => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)
const placeOf = (sim: Simulation, id: number) => sim.physics.items.get(id)!.body.translation()
const used = new Set<number>()
const rockNear = (sim: Simulation): Item => {
  const { feet } = sim.player
  const rock = [...sim.physics.nearby].filter(({ id, kind, mass }) => (kind === 'rock' || kind === 'stick') && mass < 6 && !used.has(id))
    .sort((a, b) => distance(a.body.translation(), feet) - distance(b.body.translation(), feet))[0]!
  used.add(rock.id)
  return rock
}
const take = ({ sim }: Walker, id: number) => {
  const { x, z } = placeOf(sim, id)
  sim.player.teleport(x, z + 0.7)
  return sim.gear.hands.take(id, placeOf(sim, id))
}
const CREATE = { build: 'test', key: null, create: true } as const

/** Somebody in the room who sends what no walker would. */
const stranger = (relay: TestRelay) => {
  const heard: Message[] = []
  const nothing = (): void => {}
  let me = -1
  const events: RoomEvents = {
    welcome: (you) => { me = you }, refused: nothing, joined: nothing, left: nothing, news: nothing, closed: nothing,
    message: (_from, body) => { heard.push(...(parseAll(body) ?? [])) },
  }
  const seat = relay.enter(events) as Seat
  relay.deliver()
  return { seat, heard, get id() { return me } }
}

describe('two walkers and things that go wrong', () => {
  let relay: TestRelay
  let a: Walker
  let b: Walker
  const pass = (seconds: number): void => together(relay, [a, b], seconds)

  beforeAll(() => {
    relay = new TestRelay()
    a = walker({}, 3)
    b = walker({}, 5)
    a.enter(relay, CREATE)
    relay.deliver()
    b.enter(relay)
    relay.deliver()
    pass(0.5)
  }, 120_000)

  it('two who dig at one spot in the same moment take out two scoops, not three', () => {
    const { x, z } = a.sim.player.feet
    const before = [a.sim.ground.volumeChange(), b.sim.ground.volumeChange()]
    const dug = b.sim.ground.dig(x, z + 1.2) + a.sim.ground.dig(x, z + 1.2)
    expect(dug).toBeGreaterThan(0.02)
    // The one hears of the other's scoop while their own is not told yet.
    for (let n = 0; n < 12; n++) {
      a.step()
      relay.deliver()
    }
    pass(2)
    expect(a.sim.ground.volumeChange() - before[0]!).toBeCloseTo(-dug, 4)
    expect(b.sim.ground.volumeChange() - before[1]!).toBeCloseTo(-dug, 4)
    expect(b.sim.ground.changeAt(x, z + 1.2)).toBeCloseTo(a.sim.ground.changeAt(x, z + 1.2), 4)
  })

  it('two who dig to the bottom at once have as much soil as is gone from the hole', () => {
    const { x, z } = a.sim.player.feet
    const before = [a.sim.ground.volumeChange(), b.sim.ground.volumeChange()]
    let dug = 0
    // The sides slide in, so it takes many scoops to get down to where no shovel goes deeper.
    for (let scoop = 0; scoop < 45; scoop++) {
      dug += a.sim.ground.dig(x + 2, z + 1.5) + b.sim.ground.dig(x + 2, z + 1.5)
      pass(0.15)
    }
    pass(1)
    expect(a.sim.ground.changeAt(x + 2, z + 1.5)).toBeLessThan(-0.85)
    expect(a.sim.ground.volumeChange() - before[0]!).toBeCloseTo(-dug, 3)
    expect(b.sim.ground.volumeChange() - before[1]!).toBeCloseTo(-dug, 3)
    expect(b.sim.ground.changeAt(x + 2, z + 1.5)).toBeCloseTo(a.sim.ground.changeAt(x + 2, z + 1.5), 4)
  })

  it('somebody who asks again and again is told once what the forest is like', () => {
    const odd = stranger(relay)
    for (let n = 0; n < 30; n++) odd.seat.toAll(encode({ type: 'ask', of: a.shared.player }))
    pass(1)
    expect(odd.heard.filter((message) => message.type === 'state' && message.part === 0)).toHaveLength(1)
    odd.seat.leave()
    pass(0.2)
  })

  it('things that are not in the forest are in nobody\'s book', () => {
    const odd = stranger(relay)
    const count = countOfThings(a.sim.layout)
    for (let id = count; id < count + 40; id++) odd.seat.toAll(encode({ type: 'op', op: { type: 'claim', id } }))
    odd.seat.toAll(encode({ type: 'op', op: { type: 'hold', id: 999_999 } }))
    pass(0.3)
    for (const { shared } of [a, b]) expect([...shared.ledger.keys()].filter((id) => id >= count)).toEqual([])
    odd.seat.leave()
    pass(0.2)
  })

  it('of many splashes at once only the first few throw up their drops, and a later one does again', () => {
    const odd = stranger(relay)
    const { sim } = a
    const { feet } = sim.player
    const wet = Array.from({ length: 120 }, (_, i) => feet.x - 6 + i * 0.1)
      .flatMap((x) => Array.from({ length: 30 }, (_, k) => ({ x, z: zAt(x, -1.5 + k * 0.1) })))
      .filter(({ x, z }) => sim.water.sim.depthAt(x, z) > 0.04)
    expect(wet.length).toBeGreaterThan(100)
    // So deep that the splashes before leave some of it there.
    const [deepest, nextTo] = wet.toSorted((one, two) => sim.water.sim.depthAt(two.x, two.z) - sim.water.sim.depthAt(one.x, one.z))
    const splashAt = ({ x, z }: (typeof wet)[number]): string => {
      const position = { x, y: sim.water.sim.surfaceAt(x, z)!, z }
      return encode({ type: 'told', event: { type: 'splash', itemId: null, position, strength: 1, size: 0.3, velocity: { x: 0, y: -6, z: 0 } } })
    }
    const splashes = () => a.heard.flatMap((event) => (event.type === 'splash' ? [event] : []))
    // Splashes where there is no water throw up nothing, and take nothing from those that follow.
    const dry = { x: feet.x, y: sim.ground.heightAt(feet.x, zAt(feet.x, 6)), z: zAt(feet.x, 6) }
    const onTheBank = encode({ type: 'told', event: { type: 'splash', itemId: null, position: dry, strength: 1, size: 0.3, velocity: { x: 0, y: -6, z: 0 } } })
    a.heard.length = 0
    for (const frame of inFrames([...Array.from({ length: 20 }, () => onTheBank), ...Array.from({ length: 60 }, (_, n) => splashAt(wet[(n * 37) % wet.length]!))])) odd.seat.toOthers(frame)
    pass(0.2)
    // All of them are heard and move the water.
    expect(splashes()).toHaveLength(80)
    const thrown = splashes().filter(({ drops }) => drops.length > 0).length
    expect(thrown).toBeGreaterThan(4)
    expect(thrown).toBeLessThan(12)
    // What one player sends takes nothing from the splashes of another.
    const other = stranger(relay)
    a.heard.length = 0
    other.seat.toOthers(splashAt(deepest!))
    pass(0.2)
    expect(splashes()[0]!.drops.length).toBeGreaterThan(8)
    other.seat.leave()
    pass(4)
    a.heard.length = 0
    odd.seat.toOthers(splashAt(nextTo!))
    pass(0.2)
    expect(splashes()).toHaveLength(1)
    expect(splashes()[0]!.drops.length).toBeGreaterThan(8)
    expect(a.said).not.toContain('unheard')
    odd.seat.leave()
    pass(0.2)
  })

  it('what somebody calls themselves is believed only if it is a name', () => {
    const odd = stranger(relay)
    pass(0.2)
    const called = (): string => a.sim.companions.nameOf(odd.id)
    const noNames = ['"<img src=x onerror=alert(1)>"', '5', `"${'a'.repeat(21)}"`, '"An\\u202ena"', '" Anna"', '"An  na"', '""', 'null', '["Anna"]']
    for (const noName of noNames) {
      odd.seat.toOthers(`["n",${noName}]`)
      pass(0.1)
      expect(called(), noName).toBe('')
    }
    odd.seat.toOthers('["n","Odd One"]')
    pass(0.1)
    expect(called()).toBe('Odd One')
    expect(b.sim.companions.nameOf(odd.id)).toBe('Odd One')
    // What is no name does not take away the one before.
    odd.seat.toOthers('["n","<b>Odd</b>"]')
    pass(0.1)
    expect(called()).toBe('Odd One')
    // Nobody is given the name of another.
    expect(a.sim.companions.nameOf(b.shared.player)).toBe('')
    odd.seat.leave()
    pass(0.2)
    expect(called()).toBe('')
  })

  it('somebody who changes their name without end is not listened to any more', () => {
    const odd = stranger(relay)
    pass(0.2)
    const unheard = (): number => a.said.filter((word) => word === 'unheard').length
    const before = unheard()
    // Every new name can change what all the others wear: it costs more than a step.
    const names = Array.from({ length: 5000 }, (_, n) => encode({ type: 'name', name: `Odd ${n}` }))
    for (const frame of inFrames(names)) odd.seat.toOthers(frame)
    relay.deliver()
    a.step()
    expect(unheard()).toBe(before + 1)
    expect(a.sim.companions.nameOf(odd.id)).not.toBe('Odd 4999')
    expect(a.sim.companions.nameOf(b.shared.player)).toBe('')
    expect(a.shared.players).toEqual([b.shared.player])
    odd.seat.leave()
    pass(0.2)
  })

  it('somebody who sends far more than a walker ever would is not listened to any more, and the others are', () => {
    const odd = stranger(relay)
    const feet = a.sim.player.feet
    const noise = encode({ type: 'told', event: { type: 'impact', surface: 'stone', position: feet, strength: 5 } })
    a.heard.length = 0
    for (const frame of inFrames(Array.from({ length: 40_000 }, () => noise))) odd.seat.toOthers(frame)
    relay.deliver()
    a.step()
    expect(a.said).toContain('unheard')
    // Most of the noise was never made.
    expect(a.heard.filter((event) => event.type === 'impact').length).toBeLessThan(20_000)
    expect(a.shared.players).toEqual([b.shared.player])
    a.heard.length = 0
    odd.seat.toOthers(noise)
    pass(0.5)
    expect(a.heard.filter((event) => event.type === 'impact')).toHaveLength(0)
    expect(a.sim.companions.get(b.shared.player)).not.toBeNull()
    odd.seat.leave()
    pass(0.2)
  })

  describe('stones without end', () => {
    const LEVEL = { x: 0, y: 0, z: 0, w: 1 }
    const still = { x: 0, y: 0, z: 0 }
    const stonesOf = (sim: Simulation): readonly number[] => [...sim.physics.items.keys()].filter((id) => isSpareStone(sim.layout, id))
    const unheard = (): number => a.said.filter((word) => word === 'unheard').length
    /** All stones there are, lying still beside each other: a heap of so many would take most of a minute. */
    const states = () => spareStones(a.sim.layout).map(({ id }, n) => {
      const { x, y, z } = a.sim.player.feet
      return { id, position: { x: x + (n % 40), y, z: z + 2 + Math.floor(n / 40) }, rotation: LEVEL, velocity: still, spin: still, resting: true, fixed: false }
    })
    const inPieces = (all: ReturnType<typeof states>) => Array.from({ length: Math.ceil(all.length / MOST_AT_ONCE) }, (_, n) => all.slice(n * MOST_AT_ONCE, (n + 1) * MOST_AT_ONCE))
    const claims = (all: ReturnType<typeof states>): readonly string[] => all.map(({ id }) => encode({ type: 'op', op: { type: 'claim', id } }))

    it('are the end of listening to somebody', () => {
      const [odd, before, all] = [stranger(relay), unheard(), states()]
      pass(0.2)
      for (const claim of claims(all)) odd.seat.toAll(claim)
      for (const things of inPieces(all)) odd.seat.toOthers(encode({ type: 'things', things }))
      pass(0.5)
      expect(unheard()).toBe(before + 1)
      expect(a.shared.players).not.toContain(odd.id)
      expect(stonesOf(a.sim).length).toBeLessThan(all.length / 2)
      odd.seat.leave()
      pass(0.2)
    })

    it('do not come into being by a side door either: told of first and claimed at once, or left behind out of a backpack', () => {
      const [odd, before, all] = [stranger(relay), stonesOf(a.sim).length, states().slice(-160)]
      pass(0.2)
      for (const things of inPieces(all)) odd.seat.toOthers(encode({ type: 'things', things }))
      for (const claim of claims(all)) odd.seat.toAll(claim)
      pass(0.5)
      expect(stonesOf(a.sim).length).toBe(before)
      for (const { id } of all) odd.seat.toAll(encode({ type: 'op', op: { type: 'stow', id } }))
      pass(0.5)
      expect(a.shared.players).toContain(odd.id)
      odd.seat.leave()
      pass(0.5)
      expect(stonesOf(a.sim).length).toBe(before)
      // Nor in the saved walk, where they would come back with every load.
      expect(a.shared.farThings.filter(({ id }) => isSpareStone(a.sim.layout, id))).toEqual([])
    })
  })

  it('what a walker did just before the room was lost still counts', () => {
    const rock = rockNear(a.sim)
    expect(take(a, rock.id)).toBe('held')
    pass(1.5)
    expect(a.sim.gear.stowHeld()).toBe(true)
    // The room never hears that it has got into the backpack.
    for (let n = 0; n < 60; n++) a.step()
    a.leave()
    relay.deliver()
    expect(a.shared.ledger.get(rock.id)).toEqual({ owner: a.shared.player, holder: null, packedBy: a.shared.player })
    a.sim.gear.selectSlot(0)
    for (let n = 0; n < 5; n++) a.step()
    expect(a.sim.hands.item?.id).toBe(rock.id)
    expect(a.sim.physics.items.get(rock.id)!.body.isEnabled()).toBe(true)
  })
})

describe('walkers who leave', () => {
  let relay: TestRelay
  let a: Walker
  let b: Walker
  let c: Walker
  let moved: Item

  beforeAll(() => {
    relay = new TestRelay()
    a = walker({}, 2)
    b = walker({}, 4)
    c = walker({}, 6)
    // Before anybody else comes, the first one carries a rock somewhere else.
    moved = rockNear(a.sim)
    take(a, moved.id)
    for (let n = 0; n < 60; n++) a.step()
    for (let n = 0; n < 30; n++) a.step({ forward: 1 })
    a.sim.gear.putDown()
    for (let n = 0; n < 120; n++) a.step()
    a.enter(relay, CREATE)
    relay.deliver()
    b.enter(relay)
    relay.deliver()
    together(relay, [a, b], 0.5)
  }, 120_000)

  it('somebody who leaves while another is still arriving is gone for that one too', () => {
    const rock = rockNear(b.sim)
    expect(take(b, rock.id)).toBe('held')
    together(relay, [a, b], 1.2)
    expect(b.sim.gear.stowHeld()).toBe(true)
    together(relay, [a, b], 1)
    expect(a.shared.ledger.get(rock.id)?.packedBy).toBe(b.shared.player)
    c.enter(relay)
    // The newcomer has asked, and the answer will still have the one in it who leaves now.
    relay.deliver(1)
    b.leave()
    relay.deliver()
    expect(c.said).toEqual(['arrived'])
    together(relay, [a, c], 3)
    for (const { sim, shared } of [a, c]) {
      expect(shared.ledger.get(rock.id)).toMatchObject({ holder: null, packedBy: null })
      expect(sim.physics.items.get(rock.id)!.body.isEnabled()).toBe(true)
    }
    expect(c.shared.players).toEqual([a.shared.player])
    expect(distance(placeOf(a.sim, rock.id), placeOf(c.sim, rock.id))).toBeLessThan(0.05)
  })

  it('what somebody carried when they left lies where they carried it, and their soil where they stood', () => {
    const lay = placeOf(c.sim, moved.id)
    const before = c.sim.ground.volumeChange()
    expect(take(a, a.sim.shovelId)).toBe('held')
    together(relay, [a, c], 1.5)
    a.sim.gear.primaryStart()
    for (let n = 0; n < 150; n++) {
      a.step({}, -1.1)
      c.step()
      relay.deliver()
    }
    a.sim.gear.primaryEnd({ x: 0, y: 0, z: 0 })
    a.sim.gear.putDown()
    const soil = a.sim.gear.backpack.soil
    expect(soil).toBeGreaterThan(0.01)
    together(relay, [a, c], 0.5)
    expect(c.sim.ground.volumeChange() - before).toBeCloseTo(-soil, 3)

    expect(take(a, moved.id)).toBe('held')
    together(relay, [a, c], 1.2)
    for (let n = 0; n < 240; n++) {
      a.step({ forward: 1 })
      c.step()
      relay.deliver()
    }
    const carried = placeOf(a.sim, moved.id)
    expect(distance(carried, lay)).toBeGreaterThan(3)
    a.leave()
    together(relay, [c], 4)
    const found = placeOf(c.sim, moved.id)
    expect(Math.hypot(found.x - carried.x, found.z - carried.z)).toBeLessThan(2)
    expect(distance(found, lay)).toBeGreaterThan(2)
    // Their soil is back on the ground, heaped by the one who stays.
    expect(c.sim.ground.volumeChange() - before).toBeCloseTo(0, 3)
    expect(c.sim.gear.backpack.soil).toBe(0)
  })
})
