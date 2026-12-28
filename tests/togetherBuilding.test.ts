import { beforeAll, describe, expect, it } from 'vitest'
import { add, length, sub, vec3, type Vec3 } from '../src/core/math'
import { readWalk, writeWalk } from '../src/game/savedWalk'
import { Building } from '../src/game/systems/building'
import { loadRapier, STEP, type Item } from '../src/physics/physicsWorld'
import { lumpKey, type Lump } from '../src/world/daub'
import { LAYOUT, TestRelay, together, walker, type Walker } from './roomRelay'

beforeAll(loadRapier)

const LOAD = 0.017
/** Nothing that lies there exists for somebody who stayed at the start, metres. */
const FAR = 130
const mudOf = ({ sim }: Walker): readonly Lump[] => [...sim.get(Building).daub.all].toSorted((a, b) => a.at.x - b.at.x || a.at.y - b.at.y || a.at.z - b.at.z)
const throwMud = ({ sim }: Walker, at: Vec3, volume = LOAD): boolean => sim.get(Building).daub.put(at, vec3(0, 0, 1), volume)
const thing = ({ sim }: Walker, id: number): Item => sim.physics.items.get(id)!
const longOf = ({ shape, scale }: Item): number => shape.kind === 'rock' ? 0 : length(sub(shape.limbs[0]!.at(-1)!, shape.limbs[0]![0]!)) * scale
const soilOf = ({ sim }: Walker): number => sim.ground.volumeChange() + sim.get(Building).daub.volume()

describe('building in a room', () => {
  let relay: TestRelay
  let a: Walker
  let b: Walker
  let stick: number
  const pass = (seconds: number): void => together(relay, [a, b], seconds)
  const middle = (): Vec3 => thing(a, stick).body.translation()
  /** So high on the stick that no mud reaches the ground from there. */
  const high = (): Vec3 => { const { x, z } = middle(); return vec3(x, a.sim.ground.heightAt(x, z) + 0.6, z) }

  beforeAll(() => {
    relay = new TestRelay()
    a = walker({}, 3)
    b = walker({}, 5)
    a.enter(relay, { build: 'test', key: null, create: true })
    relay.deliver()
    b.enter(relay)
    relay.deliver()
    pass(1)
    const { feet } = a.sim.player
    stick = [...a.sim.physics.nearby].filter((item) => item.kind === 'stick' && longOf(item) > 0.8)
      .toSorted((one, other) => length(sub(one.body.translation(), feet)) - length(sub(other.body.translation(), feet)))[0]!.id
  }, 300_000)

  it('a stick that one stands up stands for the other too', () => {
    const { x, z } = thing(a, stick).body.translation()
    a.sim.player.teleport(x, z + 0.7)
    expect(a.sim.gear.hands.take(stick, thing(a, stick).body.translation())).toBe('held')
    pass(1.5)
    expect(a.sim.gear.canStandUp).toBe(true)
    a.sim.gear.standUp()
    pass(2)
    for (const one of [a, b]) expect(one.sim.physics.isFast(thing(one, stick))).toBe(true)
    expect(length(sub(thing(b, stick).body.translation(), middle()))).toBeLessThan(0.02)
    expect(b.sim.physics.isCarried(stick)).toBe(false)
  })

  it('both see the mud that either of them throws on it, and two who throw at the same moment both count', () => {
    throwMud(a, high())
    pass(0.5)
    expect(mudOf(b)).toEqual(mudOf(a))
    expect(mudOf(b)).toHaveLength(1)
    throwMud(a, high(), 0.005)
    throwMud(b, high(), 0.006)
    pass(0.5)
    expect(mudOf(a)).toHaveLength(1)
    expect(mudOf(a)[0]!.volume).toBeCloseTo(LOAD + 0.011, 6)
    expect(mudOf(b)[0]!.volume).toBeCloseTo(LOAD + 0.011, 6)
  })

  it('who comes later finds it all, and the saved walk of a guest holds it as well', () => {
    const third = walker({}, 1)
    third.enter(relay)
    together(relay, [a, b, third], 1)
    expect(third.said).toEqual(['arrived'])
    expect(mudOf(third).map(({ at }) => at)).toEqual(mudOf(a).map(({ at }) => at))
    expect(mudOf(third)[0]!.volume).toBeCloseTo(mudOf(a)[0]!.volume, 6)
    expect(third.sim.physics.isFast(thing(third, stick))).toBe(true)
    expect(length(sub(thing(third, stick).body.translation(), middle()))).toBeLessThan(0.02)
    const kept = readWalk(writeWalk(third.sim.remember({ yaw: 0, pitch: 0 }, third.shared.farThings)), LAYOUT)!
    expect(kept.mud).toHaveLength(1)
    expect(kept.things.find(({ id }) => id === stick)!.fast).toBe(true)
    third.leave()
    pass(0.2)
  }, 180_000)

  it('a stone that was taken away before mud was thrown where it lay is loose for those who come later, too', () => {
    const { feet } = a.sim.player
    const stone = [...a.sim.physics.nearby].filter((item) => item.kind === 'rock' && item.body.isSleeping() && !a.sim.physics.isFast(item))
      .toSorted((one, two) => length(sub(one.body.translation(), feet)) - length(sub(two.body.translation(), feet)))[0]!
    const lay = stone.body.translation()
    stone.body.setTranslation(add(lay, vec3(3, 0.5, 0)), true)
    pass(3)
    a.sim.get(Building).daub.put(lay, vec3(0, 1, 0), LOAD)
    pass(0.5)
    const third = walker({}, 1)
    third.enter(relay)
    // Looked at in the moment of the arrival: a stone that is awake is put right by the next message about it, one that sleeps never is.
    for (let n = 0; n < 60 && third.said.length === 0; n++) together(relay, [a, b, third], STEP)
    expect(third.said).toEqual(['arrived'])
    expect([a, b, third].map((one) => one.sim.physics.isFast(thing(one, stone.id)))).toEqual([false, false, false])
    third.leave()
    for (const { at, volume } of mudOf(a)) if (length(sub(at, lay)) < 0.3) a.sim.get(Building).daub.take(lumpKey({ at }), volume)
    pass(1)
    expect(mudOf(b)).toHaveLength(1)
  }, 180_000)

  it('a stick that loses its hold falls for both, no matter who stood it up', () => {
    const { feet } = b.sim.player
    const other = [...b.sim.physics.nearby].filter((item) => item.kind === 'stick' && item.id !== stick && longOf(item) > 0.5)
      .toSorted((one, two) => length(sub(one.body.translation(), feet)) - length(sub(two.body.translation(), feet)))[0]!
    const lay = other.body.translation()
    b.sim.player.teleport(lay.x, lay.z + 0.7)
    expect(b.sim.gear.hands.take(other.id, lay)).toBe('held')
    pass(1.5)
    b.sim.gear.standUp()
    pass(2)
    for (const one of [a, b]) expect(one.sim.physics.isFast(thing(one, other.id))).toBe(true)
    // The first player looks after the place, and digs away what the stick of the second one stands in.
    const { x, z } = other.body.translation()
    for (let n = 0; n < 3; n++) a.sim.ground.dig(x, z)
    pass(4)
    for (const one of [a, b]) expect(one.sim.physics.isFast(thing(one, other.id))).toBe(false)
    expect(length(sub(thing(a, other.id).body.translation(), thing(b, other.id).body.translation()))).toBeLessThan(0.03)
  }, 180_000)

  it('wood that hardly moves when it loses its hold is loose for both all the same', () => {
    const { feet } = b.sim.player
    const other = [...b.sim.physics.nearby].filter((item) => item.kind === 'stick' && item.id !== stick && item.body.isSleeping() && !b.sim.physics.isFast(item))
      .toSorted((one, two) => length(sub(one.body.translation(), feet)) - length(sub(two.body.translation(), feet)))[0]!
    throwMud(b, other.body.translation())
    pass(1)
    for (const one of [a, b]) expect(one.sim.physics.isFast(thing(one, other.id))).toBe(true)
    b.sim.get(Building).loosen(other)
    pass(2)
    for (const one of [a, b]) expect(one.sim.physics.isFast(thing(one, other.id))).toBe(false)
  }, 180_000)

  it('mud whose wood is taken away comes down once, not once for each player', () => {
    const [before, inGround] = [soilOf(a), a.sim.ground.volumeChange()]
    // The second player pulls it out.
    const at = middle()
    b.sim.player.teleport(at.x, at.z + 0.7)
    pass(0.3)
    expect(b.sim.gear.hands.take(stick, at)).toBe('held')
    pass(3)
    for (const one of [a, b]) {
      expect(mudOf(one)).toHaveLength(0)
      expect(soilOf(one)).toBeCloseTo(before, 4)
    }
    const { x, z } = at
    expect(a.sim.ground.changeAt(x, z)).toBeCloseTo(b.sim.ground.changeAt(x, z), 5)
    expect(a.sim.ground.volumeChange() - inGround).toBeGreaterThan(LOAD * 0.9)
  })
})

describe('building far away from the others', () => {
  it('nobody lets fall what somebody else built where they cannot see it, and who comes later knows about it', () => {
    const relay = new TestRelay()
    const [host, guest] = [walker({}, 3), walker({}, 5)]
    host.enter(relay, { build: 'test', key: null, create: true })
    relay.deliver()
    guest.enter(relay)
    together(relay, [host, guest], 0.5)
    const { x, z } = guest.sim.player.feet
    guest.sim.teleport(x + FAR, z)
    together(relay, [host, guest], 3)
    const { feet } = guest.sim.player
    const item = [...guest.sim.physics.nearby].filter((one) => one.kind === 'stick' && longOf(one) > 0.8 && one.body.isSleeping() && Math.abs(one.body.translation().x - x) > FAR - 25)
      .toSorted((one, other) => length(sub(one.body.translation(), feet)) - length(sub(other.body.translation(), feet)))[0]!
    // Nobody ever held it: mud alone makes it fast.
    const at = item.body.translation()
    throwMud(guest, at)
    guest.sim.get(Building).daub.put(add(at, vec3(0, 0.5, 0)), vec3(0, 0, 1), LOAD)
    guest.sim.ground.heap(at.x + 1.5, at.z + 1.5, 0.01)
    expect(host.sim.physics.items.has(item.id)).toBe(false)
    // One lump lies on the ground with the stick, the other one hangs in the air: the guest decides about both.
    together(relay, [host, guest], 2)
    expect(mudOf(guest)).toHaveLength(1)
    expect(mudOf(host).map((lump) => lump.at)).toEqual(mudOf(guest).map((lump) => lump.at))
    expect(host.sim.ground.volumeChange()).toBeCloseTo(guest.sim.ground.volumeChange(), 4)
    expect(host.shared.farThings.find(({ id }) => id === item.id)?.fast).toBe(true)
  }, 300_000)
})

describe('what was built in an earlier walk', () => {
  it('stands as it was left, also for a guest', () => {
    const [relay, builder] = [new TestRelay(), walker()]
    const { sim } = builder
    const { feet } = sim.player
    const item = [...sim.physics.nearby].filter(({ kind }) => kind === 'stick').toSorted((one, other) => length(sub(one.body.translation(), feet)) - length(sub(other.body.translation(), feet)))[0]!
    const { x, z } = item.body.translation()
    item.body.setTranslation(vec3(x, sim.ground.heightAt(x, z) + 0.35, z), true)
    item.body.setRotation({ x: 0, y: 0, z: Math.SQRT1_2, w: Math.SQRT1_2 }, true)
    sim.physics.setFast(item, true)
    throwMud(builder, add(item.body.translation(), vec3(0, 0.1, 0)))
    for (let n = 0; n < 60; n++) builder.step()
    const place = item.body.translation()
    const [mud] = mudOf(builder)

    const host = walker({}, 0, readWalk(writeWalk(sim.remember({ yaw: 0, pitch: 0 })), LAYOUT))
    const guest = walker()
    host.enter(relay)
    together(relay, [host], 1)
    guest.enter(relay)
    together(relay, [host, guest], 1)
    for (const one of [host, guest]) {
      expect(one.sim.physics.isFast(thing(one, item.id))).toBe(true)
      expect(length(sub(thing(one, item.id).body.translation(), place))).toBeLessThan(0.01)
      expect(mudOf(one)).toHaveLength(1)
      expect(length(sub(mudOf(one)[0]!.at, mud!.at))).toBeLessThan(0.002)
      expect(mudOf(one)[0]!.volume).toBeCloseTo(mud!.volume, 4)
    }
  }, 300_000)
})
