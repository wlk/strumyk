import { beforeAll, describe, expect, it } from 'vitest'
import { loadRapier, type Item } from '../src/physics/physicsWorld'
import type { Simulation } from '../src/game/simulation'
import { zAt } from '../src/world/stream'
import { TestRelay, together, walker, type Walker } from './roomRelay'

beforeAll(loadRapier)

const distance = (a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }): number => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)
const placeOf = (sim: Simulation, id: number) => sim.physics.items.get(id)!.body.translation()
/** A rock that can be carried, the nearest to the player that no test has used yet. No sticks: they roll down the bank and drift away. */
const used = new Set<number>()
const rockNear = (sim: Simulation): Item => {
  const { feet } = sim.player
  const rock = [...sim.physics.nearby].filter(({ id, kind, mass }) => kind === 'rock' && mass < 6 && !used.has(id))
    .sort((a, b) => distance(a.body.translation(), feet) - distance(b.body.translation(), feet))[0]!
  used.add(rock.id)
  return rock
}
/** No rock rolls for longer than this, seconds. */
const ROLLS = 12
/** Stand next to a thing and take it. */
const take = ({ sim }: Walker, id: number) => {
  const { x, z } = placeOf(sim, id)
  sim.player.teleport(x, z + 0.7)
  return sim.gear.hands.take(id, placeOf(sim, id))
}

describe('two players in one room', () => {
  let relay: TestRelay
  let a: Walker
  let b: Walker
  const pass = (seconds: number): void => together(relay, [a, b], seconds)
  /** On a slope a thing may roll for a while. Until it lies still, the other sees it where it was a moment ago. */
  const untilItLies = (id: number): void => {
    const isLying = ({ sim }: Walker): boolean => sim.physics.items.get(id)!.body.isSleeping()
    for (let t = 0; t < ROLLS && ![a, b].every(isLying); t += 0.5) pass(0.5)
  }

  beforeAll(() => {
    relay = new TestRelay()
    a = walker({}, 3)
    b = walker({ season: 'summer', weather: 'clear' }, 5)
  }, 120_000)

  it('whoever comes later finds the forest as the first one left it, and stands beside them', () => {
    // The first one walks alone for a while: a rock carried away, a hole dug.
    const rock = rockNear(a.sim)
    expect(take(a, rock.id)).toBe('held')
    for (let n = 0; n < 60; n++) a.step()
    for (let n = 0; n < 60; n++) a.step({ forward: 1 })
    a.sim.gear.putDown()
    const { x, z } = a.sim.player.feet
    const dug = a.sim.ground.dig(x + 1.2, z)
    expect(dug).toBeGreaterThan(0)
    for (let n = 0; n < 90; n++) a.step()
    // How far it rolls when it falls is up to the slope there.
    expect(distance(placeOf(a.sim, rock.id), placeOf(b.sim, rock.id))).toBeGreaterThan(0.1)

    expect(a.sim.companions.expected).toBe(false)
    expect(a.enter(relay, { build: 'test', key: null, create: true })).toBe(true)
    relay.deliver()
    // Nobody is there yet, but the picture can get ready for them.
    expect(a.sim.companions.expected).toBe(true)
    expect(b.enter(relay)).toBe(true)
    relay.deliver()
    expect(b.said).toEqual(['arrived'])
    expect(b.shared.player).toBe(1)
    expect(distance(placeOf(a.sim, rock.id), placeOf(b.sim, rock.id))).toBeLessThan(0.02)
    expect(b.sim.ground.changeAt(x + 1.2, z)).toBeCloseTo(a.sim.ground.changeAt(x + 1.2, z), 5)
    expect(distance(a.sim.player.feet, b.sim.player.feet)).toBeLessThan(3)
    // The season is the one of the room, not the one the second player came with.
    expect(b.climate).toEqual(a.climate)
    expect(b.sim.environment).toEqual(b.sim.targetEnvironment)
  })

  it('there is one shovel, where the first player has it', () => {
    expect(distance(placeOf(a.sim, a.sim.shovelId), placeOf(b.sim, b.sim.shovelId))).toBeLessThan(0.01)
    expect(b.sim.physics.items.get(b.sim.shovelId)!.body.isFixed()).toBe(true)
  })

  it('each sees the other walk', () => {
    for (let n = 0; n < 60; n++) {
      a.step({ forward: 1 })
      b.step()
      relay.deliver()
    }
    pass(0.3)
    const seen = b.sim.companions.get(0)!
    expect(distance(seen.now.feet, a.sim.player.feet)).toBeLessThan(0.05)
    expect(a.sim.companions.get(1)).not.toBeNull()
  })

  it('a rock that one carries is in their hands for the other too, and lies where they put it down', () => {
    const rock = rockNear(a.sim)
    expect(take(a, rock.id)).toBe('held')
    pass(1.5)
    const theirs = b.sim.physics.items.get(rock.id)!
    expect(b.sim.physics.isCarried(rock.id)).toBe(true)
    expect(distance(theirs.body.translation(), rock.body.translation())).toBeLessThan(0.1)
    // The second player cannot take it out of the hands of the first.
    expect(b.sim.gear.hands.take(rock.id)).toBeNull()
    a.sim.gear.putDown()
    untilItLies(rock.id)
    expect(b.sim.physics.isCarried(rock.id)).toBe(false)
    expect(theirs.body.isDynamic()).toBe(true)
    expect(distance(theirs.body.translation(), rock.body.translation())).toBeLessThan(0.02)
  })

  it('a thrown rock lands in the same place for both', () => {
    const rock = rockNear(a.sim)
    take(a, rock.id)
    pass(1.2)
    a.sim.gear.primaryStart()
    pass(0.8)
    a.sim.gear.primaryEnd({ x: 0, y: 0, z: 0 })
    expect(a.sim.hands.item).toBeNull()
    pass(0.4)
    // On a slope it may roll back.
    for (const { sim } of [a, b]) expect(distance(placeOf(sim, rock.id), a.sim.player.feet)).toBeGreaterThan(1.5)
    untilItLies(rock.id)
    expect(distance(placeOf(a.sim, rock.id), placeOf(b.sim, rock.id))).toBeLessThan(0.02)
  })

  it('when two reach for the same rock at the same moment, one of them has it', () => {
    const rock = rockNear(a.sim)
    expect(take(a, rock.id)).toBe('held')
    expect(take(b, rock.id)).toBe('held')
    pass(0.5)
    const holders = [a, b].filter(({ sim }) => sim.hands.item?.id === rock.id)
    expect(holders).toHaveLength(1)
    const [winner, loser] = holders[0] === a ? [a, b] : [b, a]
    expect(loser.sim.physics.isCarried(rock.id)).toBe(true)
    expect(a.shared.ledger.get(rock.id)).toEqual(b.shared.ledger.get(rock.id))
    expect(a.shared.ledger.get(rock.id)!.holder).toBe(winner.shared.player)
    winner.sim.gear.putDown()
    untilItLies(rock.id)
    expect(distance(placeOf(a.sim, rock.id), placeOf(b.sim, rock.id))).toBeLessThan(0.02)
  })

  it('what one puts into the backpack is gone for the other, until it is taken out again', () => {
    const [first, second] = [rockNear(b.sim), rockNear(b.sim)]
    take(b, first.id)
    pass(1.2)
    b.sim.player.teleport(placeOf(b.sim, second.id).x, placeOf(b.sim, second.id).z + 0.7)
    expect(b.sim.gear.stowHeld()).toBe(true)
    pass(1)
    expect(a.sim.physics.items.get(first.id)!.body.isEnabled()).toBe(false)
    b.sim.gear.selectSlot(0)
    pass(1)
    expect(a.sim.physics.items.get(first.id)!.body.isEnabled()).toBe(true)
    expect(a.sim.physics.isCarried(first.id)).toBe(true)
    b.sim.gear.putDown()
    untilItLies(first.id)
    expect(distance(placeOf(a.sim, first.id), placeOf(b.sim, first.id))).toBeLessThan(0.02)
  })

  it('a hole dug by one is the same hole for the other, and no soil is lost', () => {
    const { x, z } = b.sim.player.feet
    const before = a.sim.ground.changeAt(x + 1, z)
    const volume = b.sim.ground.dig(x + 1, z)
    pass(0.3)
    expect(volume).toBeGreaterThan(0)
    expect(a.sim.ground.changeAt(x + 1, z)).toBeLessThan(before - 0.02)
    expect(a.sim.ground.changeAt(x + 1, z)).toBeCloseTo(b.sim.ground.changeAt(x + 1, z), 5)
    const placed = a.sim.ground.heap(x + 1, z, volume)
    pass(0.3)
    expect(placed).toBeCloseTo(volume, 5)
    expect(b.sim.ground.changeAt(x + 1, z)).toBeCloseTo(a.sim.ground.changeAt(x + 1, z), 5)
    const sum = (sim: Simulation) => sim.ground.allEdits().deltas.reduce((total, delta) => total + delta, 0)
    expect(sum(a.sim)).toBeCloseTo(sum(b.sim), 4)
  })

  it('the room has one weather: the one that was chosen last', () => {
    a.change({ season: 'winter', weather: 'snow' })
    pass(0.2)
    expect(b.climate).toMatchObject({ season: 'winter', weather: 'snow' })
    // Both change their mind in the same moment.
    a.change({ weather: 'fog' })
    b.change({ weather: 'overcast' })
    pass(0.2)
    expect(a.climate).toEqual(b.climate)
    expect(['fog', 'overcast']).toContain(a.climate.weather)
  })

  it('steps and splashes of the other are heard', () => {
    a.heard.length = b.heard.length = 0
    for (let n = 0; n < 120; n++) {
      a.step({ forward: 1 })
      b.step()
      relay.deliver()
    }
    const steps = b.heard.filter((event) => event.type === 'step')
    expect(steps.length).toBeGreaterThan(1)
    // What is heard from the other is not told back to them.
    expect(a.heard.filter((event) => event.type === 'step').length).toBeLessThan(steps.length + 2)
  })

  it('what one throws into the stream splashes for the other too: drops, wet banks and muddy water', () => {
    const { sim } = a
    const { feet } = sim.player
    // The deepest water within a few steps.
    const places = Array.from({ length: 30 }, (_, i) => feet.x - 3 + i * 0.2).flatMap((x) => Array.from({ length: 30 }, (_, k) => ({ x, z: zAt(x, -1.5 + k * 0.1) })))
    const { x, z } = places.reduce((best, at) => (sim.water.sim.depthAt(at.x, at.z) > sim.water.sim.depthAt(best.x, best.z) ? at : best))
    const rock = [...sim.physics.nearby].filter((item) => item.kind === 'rock' && item.body.isEnabled() && !sim.physics.isTaken(item.id)).sort((p, q) => q.mass - p.mass)[0]!
    a.heard.length = b.heard.length = 0
    const landed = b.sim.wetMarks.landed
    rock.body.setTranslation({ x, y: sim.water.sim.surfaceAt(x, z)! + 0.6, z }, true)
    rock.body.setLinvel({ x: 0, y: -6, z: 0 }, true)
    pass(2.5)
    const splashes = (walker: Walker) => walker.heard.flatMap((event) => (event.type === 'splash' && event.itemId === rock.id ? [event] : []))
    const [mine, theirs] = [splashes(a), splashes(b)]
    expect(mine.length).toBeGreaterThan(0)
    // The one who leads the rock tells of its splash, and hears nothing of it back.
    expect(theirs).toHaveLength(mine.length)
    expect(theirs[0]!.drops.length).toBeGreaterThan(8)
    expect(Math.hypot(theirs[0]!.position.x - x, theirs[0]!.position.z - z)).toBeLessThan(0.5)
    expect(theirs[0]!.velocity.y).toBeLessThan(-1)
    expect(b.sim.silt.murky).toBe(true)
    expect(b.sim.wetMarks.landed).toBeGreaterThan(landed)
  })

  it('a tree that one shakes drops its load for the other', () => {
    b.heard.length = 0
    a.sim.shakeTree(a.sim.trees.between(a.sim.player.feet.x - 5, a.sim.player.feet.x + 5)[0]!.id, 0.8, 1, 0)
    pass(0.2)
    expect(b.heard.filter((event) => event.type === 'shake')).toHaveLength(1)
  })

  it('what a player carried stays in the forest when they leave', () => {
    const [inHand, inPack] = [rockNear(b.sim), rockNear(b.sim)]
    take(b, inPack.id)
    pass(1.2)
    expect(b.sim.gear.stowHeld()).toBe(true)
    pass(1)
    take(b, inHand.id)
    pass(1.2)
    expect(a.sim.physics.items.get(inPack.id)!.body.isEnabled()).toBe(false)
    expect(a.sim.physics.isCarried(inHand.id)).toBe(true)
    const stood = b.sim.player.feet
    b.leave()
    pass(3)
    expect(a.shared.players).toEqual([])
    expect(a.sim.companions.all).toHaveLength(0)
    for (const { id } of [inHand, inPack]) {
      const item = a.sim.physics.items.get(id)!
      expect(item.body.isEnabled()).toBe(true)
      expect(item.body.isDynamic()).toBe(true)
      expect(a.sim.physics.isTaken(id)).toBe(false)
      // On a slope things roll a little before they lie still.
      expect(distance(item.body.translation(), stood)).toBeLessThan(8)
    }
    // The one who left walks on with what they have.
    expect(b.sim.hands.item?.id).toBe(inHand.id)
  })
})
