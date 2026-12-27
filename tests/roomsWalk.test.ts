import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_SETTINGS } from '../src/config/settings'
import { Rooms, type RoomEvent, type RoomState } from '../src/game/rooms'
import { encode, together as inFrames } from '../src/game/shared/messages'
import { Simulation } from '../src/game/simulation'
import { addressWith, invitationIn, invitationUrl, roomAddress } from '../src/net/invitation'
import type { Knock, RoomEvents, Wire } from '../src/net/room'
import { isName } from '../src/net/words'
import { loadRapier } from '../src/physics/physicsWorld'
import { IDLE } from '../src/player/player'
import { createLayout } from '../src/world/layout'
import { TestRelay, type Seat } from './roomRelay'

beforeAll(loadRapier)

describe('invitations', () => {
  it('an address names the room, and the password after the #', () => {
    expect(invitationIn('?room=fast-spring-duck', '#key=slow-moon-frog')).toEqual({ room: 'fast-spring-duck', key: 'slow-moon-frog' })
    expect(invitationIn('?season=winter&room=fast-spring-duck', '')).toEqual({ room: 'fast-spring-duck', key: null })
    expect(invitationIn('?season=winter', '#key=slow-moon-frog')).toBeNull()
  })

  it('anything that is no name of a room is no invitation', () => {
    expect(invitationIn('?room=../../admin', '')).toBeNull()
    expect(invitationIn('?room=Fast-Spring-Duck', '')).toBeNull()
    expect(invitationIn('?room=fast-spring-duck', '#key=<script>')).toEqual({ room: 'fast-spring-duck', key: null })
  })

  it('the address for somebody else has the room and none of the own choices', () => {
    const own = 'https://example.org/strumyk/?season=winter&quality=low#old'
    expect(invitationUrl(own, { room: 'fast-spring-duck', key: null })).toBe('https://example.org/strumyk/?room=fast-spring-duck')
    expect(invitationUrl(own, { room: 'fast-spring-duck', key: 'slow-moon-frog' })).toBe('https://example.org/strumyk/?room=fast-spring-duck#key=slow-moon-frog')
    expect(invitationIn(new URL(invitationUrl(own, { room: 'fast-spring-duck', key: 'slow-moon-frog' })).search, '#key=slow-moon-frog')).toEqual({ room: 'fast-spring-duck', key: 'slow-moon-frog' })
  })

  it('the own address keeps what else was in it, with the room or without', () => {
    const withRoom = addressWith('https://example.org/strumyk/?season=winter', { room: 'fast-spring-duck', key: 'slow-moon-frog' })
    expect(withRoom).toBe('https://example.org/strumyk/?season=winter&room=fast-spring-duck#key=slow-moon-frog')
    expect(addressWith(withRoom, null)).toBe('https://example.org/strumyk/?season=winter')
  })

  it('rooms live under the address of the relay', () => {
    expect(roomAddress('wss://rooms.example.org/', 'fast-spring-duck')).toBe('wss://rooms.example.org/rooms/fast-spring-duck')
  })
})

describe('starting, entering and leaving rooms', () => {
  // Forests take long to grow: the tests share five of them, and leave them as they found them.
  let forests: readonly Simulation[]
  let relay: TestRelay
  let wires: Wire[]
  let players: { readonly rooms: Rooms }[]
  const player = (build = 'test') => {
    const sim = forests[players.length]!
    const states: RoomState[] = []
    const events: RoomEvent[] = []
    const rooms = new Rooms(sim, 'ws://relay.test', build, {
      open: () => { const wire = relay.open(); wires.push(wire); return wire },
      climate: () => DEFAULT_SETTINGS, onClimate: () => {}, onChange: (state) => states.push(state), onEvent: (event) => events.push(event),
    })
    const step = (): void => {
      sim.step(IDLE, -0.4)
      rooms.update(0, -0.4, sim.takeEvents())
    }
    players.push({ rooms })
    return { sim, rooms, states, events, step }
  }
  /** Somebody in the room who is no walker: they send what they like. */
  const stranger = (knock?: Knock): Seat => {
    const nothing = (): void => {}
    const events: RoomEvents = { welcome: nothing, refused: nothing, joined: nothing, left: nothing, news: nothing, message: nothing, closed: nothing }
    const seat = relay.enter(events, knock) as Seat
    relay.deliver()
    return seat
  }

  beforeAll(() => {
    const layout = createLayout(7)
    forests = Array.from({ length: 5 }, () => new Simulation(layout, DEFAULT_SETTINGS, { settleSeconds: 0.5, waterSeconds: 0.5 }))
  }, 120_000)
  beforeEach(() => {
    vi.useFakeTimers()
    relay = new TestRelay()
    wires = []
    players = []
  })
  afterEach(() => {
    for (const { rooms } of players) rooms.leave()
    vi.useRealTimers()
  })

  it('a player walks alone until they open a room, which gets a name of three words', async () => {
    const a = player()
    expect(a.rooms.state).toMatchObject({ status: 'alone', name: null, players: 1 })
    const started = a.rooms.start()
    expect(a.rooms.state.status).toBe('entering')
    relay.deliver()
    expect(await started).toBe(true)
    expect(a.rooms.state).toMatchObject({ status: 'together', players: 1, isHost: true, locked: false, key: null, problem: null })
    expect(isName(a.rooms.state.name)).toBe(true)
    expect(a.events).toEqual(['started'])
    expect(a.rooms.invitation('https://example.org/?quality=low')).toBe(`https://example.org/?room=${a.rooms.state.name}`)
  })

  it('whoever has the invitation comes in, and both know how many they are', async () => {
    const [a, b] = [player(), player()]
    void a.rooms.start()
    relay.deliver()
    const entered = b.rooms.join(a.rooms.asInvitation!)
    relay.deliver()
    expect(await entered).toBe(true)
    expect(b.rooms.state).toMatchObject({ status: 'together', players: 2, isHost: false, name: a.rooms.state.name })
    expect(a.rooms.state.players).toBe(2)
    expect(a.events).toEqual(['started', 'joined'])
    expect(b.events).toEqual(['entered'])
  })

  it('the first one can put a password on the room: made up, like the name, and part of the invitation', async () => {
    const [a, b, c] = [player(), player(), player()]
    void a.rooms.start()
    relay.deliver()
    a.rooms.lock(true)
    relay.deliver()
    const { key, name } = a.rooms.state
    expect(a.rooms.state.locked).toBe(true)
    expect(isName(key)).toBe(true)
    expect(key).not.toBe(name)
    expect(a.rooms.invitation('https://example.org/')).toBe(`https://example.org/?room=${name}#key=${key}`)

    const without = b.rooms.join({ room: name!, key: null })
    relay.deliver()
    expect(await without).toBe(false)
    expect(b.rooms.state).toMatchObject({ status: 'alone', problem: 'password' })

    const withKey = c.rooms.join({ room: name!, key })
    relay.deliver()
    expect(await withKey).toBe(true)
    // Who came in with the password can pass it on, but cannot change it.
    expect(c.rooms.state).toMatchObject({ locked: true, key, isHost: false })
    c.rooms.lock(false)
    relay.deliver()
    expect(a.rooms.state.locked).toBe(true)

    a.rooms.lock(false)
    relay.deliver()
    expect(c.rooms.state).toMatchObject({ locked: false, key: null })
    expect(c.rooms.invitation('https://example.org/')).toBe(`https://example.org/?room=${name}`)
  })

  it('a fifth player finds the room full', async () => {
    const all = [player(), player(), player(), player(), player()]
    void all[0]!.rooms.start()
    relay.deliver()
    const invitation = all[0]!.rooms.asInvitation!
    const entered = all.slice(1).map(({ rooms }) => {
      const result = rooms.join(invitation)
      relay.deliver()
      return result
    })
    expect(await Promise.all(entered)).toEqual([true, true, true, false])
    expect(all[4]!.rooms.state).toMatchObject({ status: 'alone', problem: 'full' })
    expect(all[0]!.rooms.state.players).toBe(4)
  })

  it('players with another version of the game are told so', async () => {
    const [a, b] = [player('monday'), player('tuesday')]
    void a.rooms.start()
    relay.deliver()
    const entered = b.rooms.join(a.rooms.asInvitation!)
    relay.deliver()
    expect(await entered).toBe(false)
    expect(b.rooms.state.problem).toBe('build')
  })

  it('when the first one leaves, the one who is there longest decides about the password', async () => {
    const [a, b] = [player(), player()]
    void a.rooms.start()
    relay.deliver()
    a.rooms.lock(true)
    relay.deliver()
    void b.rooms.join(a.rooms.asInvitation!)
    relay.deliver()
    const { key } = a.rooms.state
    a.rooms.leave()
    relay.deliver()
    expect(a.rooms.state).toMatchObject({ status: 'alone', name: null, problem: null })
    expect(b.rooms.state).toMatchObject({ status: 'together', players: 1, isHost: true, key })
    expect(b.events).toEqual(['entered', 'left', 'host'])
    expect(relay.size).toBe(1)
  })

  it('without a relay the player stays alone and is told why', async () => {
    const a = player()
    const started = a.rooms.start()
    // Nothing is ever delivered.
    vi.advanceTimersByTime(11_000)
    expect(await started).toBe(false)
    expect(a.rooms.state).toMatchObject({ status: 'alone', problem: 'unreachable' })
  })

  it('a player whose connection breaks walks on alone, and the others see them leave', async () => {
    const [a, b] = [player(), player()]
    void a.rooms.start()
    relay.deliver()
    void b.rooms.join(a.rooms.asInvitation!)
    relay.deliver()
    for (let n = 0; n < 30; n++) {
      a.step()
      b.step()
      relay.deliver()
    }
    expect(a.sim.companions.all).toHaveLength(1)
    relay.cut(wires[1]!)
    relay.deliver()
    expect(b.rooms.state).toMatchObject({ status: 'alone', problem: 'lost' })
    expect(b.events).toContain('lost')
    expect(b.sim.companions.all).toHaveLength(0)
    expect(a.rooms.state.players).toBe(1)
    expect(a.sim.companions.all).toHaveLength(0)
    // The walk goes on.
    b.step()
  })

  it('if nobody tells what the forest is like, the player gives up and walks alone', async () => {
    const [a, b, c] = [player(), player(), player()]
    void a.rooms.start()
    relay.deliver()
    void b.rooms.join(a.rooms.asInvitation!)
    relay.deliver()
    expect(b.rooms.state.status).toBe('together')
    // The third one is let in, but the two who are there never answer.
    relay.deaf = true
    const late = c.rooms.join(a.rooms.asInvitation!)
    relay.deliver()
    expect(c.rooms.state.status).toBe('entering')
    // First the one who is there longest is asked, then the other one.
    for (let n = 0; n < 2; n++) {
      vi.advanceTimersByTime(5_100)
      relay.deliver()
    }
    expect(await late).toBe(false)
    expect(c.rooms.state).toMatchObject({ status: 'alone', problem: 'silent' })
    expect(a.rooms.state.players).toBe(2)
  })

  it('an answer that never ends is not waited for', async () => {
    const odd = stranger({ build: 'test', key: null, create: true })
    const b = player()
    const late = b.rooms.join({ room: 'slow-moon-frog', key: null })
    relay.deliver()
    expect(b.rooms.state.status).toBe('entering')
    // A piece now and then, always just in time, and four hundred of them announced.
    for (let part = 0; part < 25 && b.rooms.state.status === 'entering'; part++) {
      odd.toOne(1, encode({ type: 'state', part, of: 400, text: 'x' }))
      relay.deliver()
      vi.advanceTimersByTime(5_000)
    }
    expect(await late).toBe(false)
    expect(b.rooms.state).toMatchObject({ status: 'alone', problem: 'silent' })
  })

  it('a room in which the only other one sends without end is given up, and the walk goes on', async () => {
    const a = player()
    void a.rooms.start()
    relay.deliver()
    const odd = stranger()
    expect(a.rooms.state).toMatchObject({ status: 'together', players: 2 })
    const noise = encode({ type: 'told', event: { type: 'step', surface: 'leaves', pace: 'run', position: a.sim.player.feet } })
    for (const frame of inFrames(Array.from({ length: 40_000 }, () => noise))) odd.toOthers(frame)
    relay.deliver()
    expect(a.rooms.state).toMatchObject({ status: 'alone', problem: 'lost' })
    expect(a.events).toEqual(['started', 'joined', 'lost'])
    a.step()
  })
})
