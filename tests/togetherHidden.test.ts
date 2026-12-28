import { beforeAll, describe, expect, it } from 'vitest'
import { Environment } from '../src/game/systems/environment'
import { Rainwater } from '../src/game/systems/rainwater'
import { loadRapier } from '../src/physics/physicsWorld'
import { AT_ONCE, TestRelay, walker, type Walker } from './roomRelay'
import { goesOn } from './session'

beforeAll(loadRapier)

const YAW = 0.8
const distance = (a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }): number => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)

/** Browsers draw nothing in a hidden tab, so its player takes no steps, but still hears the room: only those in `seen` walk on. */
const pass = (relay: TestRelay, seen: readonly Walker[], seconds: number): void => {
  for (let t = 0; t < seconds; t += 1 / 60) {
    for (const each of seen) each.step()
    relay.deliver()
  }
}

describe('a player whose tab is hidden, because they are sending the address to somebody', () => {
  let relay: TestRelay
  let host: Walker
  let guest: Walker
  let rock: number

  beforeAll(() => {
    relay = new TestRelay()
    host = walker({ name: 'Anna' }, 3)
    guest = walker({ name: 'Bob' }, 5)
    const { feet } = host.sim.player
    rock = [...host.sim.physics.nearby].filter(({ kind, mass }) => kind === 'rock' && mass < 6)
      .sort((a, b) => distance(a.body.translation(), feet) - distance(b.body.translation(), feet))[0]!.id
    const { x, y, z } = host.sim.physics.items.get(rock)!.body.translation()
    host.sim.player.teleport(x, z + 0.7)
    expect(host.sim.gear.hands.take(rock, { x, y, z })).toBe('held')
    host.enter(relay, { build: 'test', key: null, create: true })
    for (let n = 0; n < 90; n++) {
      host.step({ yaw: YAW })
      relay.deliver()
    }
    // From here on the host takes no step any more.
    guest.enter(relay)
    pass(relay, [guest], 1)
  }, 120_000)

  it('is seen by whoever comes in, where they stand and with what they carry', () => {
    expect(guest.said).toEqual(['arrived'])
    const seen = guest.sim.companions.get(0)
    expect(seen).not.toBeNull()
    expect(distance(seen!.now.feet, host.sim.player.feet)).toBeLessThan(0.01)
    expect(seen!.now.yaw).toBeCloseTo(YAW, 2)
    expect(guest.sim.companions.nameOf(0)).toBe('Anna')
    expect(guest.sim.physics.isCarried(rock)).toBe(true)
    expect(distance(guest.sim.physics.items.get(rock)!.body.translation(), host.sim.physics.items.get(rock)!.body.translation())).toBeLessThan(0.05)
  })

  it('stays there for as long as the tab is hidden, and walks on afterwards', () => {
    pass(relay, [guest], 5)
    expect(distance(guest.sim.companions.get(0)!.now.feet, host.sim.player.feet)).toBeLessThan(0.01)
    const { x, z } = host.sim.player.feet
    host.sim.player.teleport(x + 1, z)
    pass(relay, [host, guest], 1)
    expect(distance(guest.sim.companions.get(0)!.now.feet, host.sim.player.feet)).toBeLessThan(0.05)
    expect(host.sim.companions.get(1)).not.toBeNull()
  })
})

describe('rain that falls while somebody is in another tab', () => {
  const gathered = ({ sim }: Walker): number => sim.get(Rainwater).gathered
  it('has fallen on their forest as well when they come back, and whoever asks them meanwhile hears how much', () => {
    const relay = new TestRelay()
    const [host, guest, late] = [3, 5, 7].map((spot) => walker({ season: 'summer', weather: 'clear' }, spot, null, AT_ONCE)) as [Walker, Walker, Walker]
    /** The guest stands in it. Only weather and rain go on for them, and for the host the clock on the wall. */
    const passHidden = (seconds: number): void => {
      // The host hears at once what was said, and then nothing until they look again.
      relay.deliver()
      goesOn(guest.sim, [Environment, Rainwater], seconds)
      host.hide(seconds)
      pass(relay, [guest], 0.1)
    }
    host.enter(relay, { build: 'test', key: null, create: true })
    guest.enter(relay)
    pass(relay, [host, guest], 1)
    guest.change({ weather: 'rain', intensity: 1 })
    passHidden(40)
    guest.change({ weather: 'fog', intensity: 0.5 })
    passHidden(10)
    expect(gathered(guest)).toBeGreaterThan(0.025)
    late.enter(relay)
    relay.deliver()
    pass(relay, [late], 0.1)
    expect(late.said).toEqual(['arrived'])
    expect(gathered(late) / gathered(guest)).toBeCloseTo(1, 1)
    passHidden(10)
    pass(relay, [host, guest], 0.5)
    expect(gathered(host) / gathered(guest)).toBeCloseTo(1, 1)
    expect(host.sim.environment.wetness).toBeCloseTo(guest.sim.environment.wetness, 2)
  }, 120_000)

  it('is nothing to somebody who walks alone: their forest waits for them', () => {
    const alone = walker({ season: 'summer', weather: 'rain', intensity: 1 }, 3, null, AT_ONCE)
    alone.step()
    alone.sim.get(Rainwater).stands(0)
    alone.hide(600)
    alone.step()
    expect(gathered(alone)).toBeLessThan(0.001)
  }, 60_000)
})

it('nobody is seen before their walk has begun', () => {
  const relay = new TestRelay()
  const [growing, guest] = [walker({}, 3, null, AT_ONCE), walker({}, 5, null, AT_ONCE)]
  // The way into a room is open while the forest still grows.
  growing.enter(relay, { build: 'test', key: null, create: true })
  guest.enter(relay)
  pass(relay, [guest], 0.5)
  expect(guest.sim.companions.get(0)).toBeNull()
  pass(relay, [growing, guest], 0.5)
  expect(guest.sim.companions.get(0)).not.toBeNull()
}, 60_000)
