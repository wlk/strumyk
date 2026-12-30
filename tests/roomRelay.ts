import { climateOf, DEFAULT_SETTINGS, type Settings } from '../src/config/settings'
import type { SavedWalk } from '../src/game/savedWalk'
import { SharedWorld } from '../src/game/shared/sharedWorld'
import { choose, choosesWeather, chosen, climateNow, followRoom, followSky, toSave, walkAlone, type Choices } from '../src/game/shell/choices'
import { Simulation, type GameEvent } from '../src/game/simulation'
import type { WarmUp } from '../src/game/systems/approach'
import { Skies } from '../src/game/systems/skies'
import type { Link } from '../src/net/link'
import { admit, lock, NEW_ROOM, newsFor, receivers, type Kept, type Member } from '../src/net/relay'
import { dispatch, type Knock, type RoomEvents, type Wire } from '../src/net/room'
import { control, fromPlayer, PROTOCOL, readPlayerFrame, toAll, toOne, toOthers, type Refusal } from '../src/net/wire'
import { randomName } from '../src/net/words'
import { IDLE, type MoveIntent } from '../src/player/player'
import { createLayout } from '../src/world/layout'

export interface Seat extends Link { readonly leave: () => void; readonly lock: (on: boolean) => void; readonly send: (frame: string) => void }

/** A relay without sockets that follows the rules of the real one. Frames wait until `deliver` passes them on, in order. */
export class TestRelay {
  private members: readonly Member[] = []
  private kept: Kept | null = null
  private readonly ears = new Map<number, (frame: string) => void>()
  private waiting: (readonly [to: number | (() => void), frame: string])[] = []
  private clock = 0
  /** What the relay sent to the players who were let in, for tests that look at the wire. */
  readonly sent: string[] = []
  /** Players hear nothing from each other, as if those who should answer were asleep. */
  deaf = false

  private queue(to: number, frame: string): void { this.waiting.push([to, frame]) }

  /** Somebody knocks. Null if they are not let in. */
  enter(events: RoomEvents, knock: Knock = { build: 'test', key: null, create: false }): Seat | null {
    return this.admit((frame) => dispatch(frame, events), knock)
  }

  /** The same through a socket, as the game does it: the first frame has to be the hello. */
  open(): Wire {
    let seat: Seat | null = null
    let closed = false
    const wire: Wire = {
      onopen: null, onmessage: null, onclose: null, onerror: null,
      send: (frame) => {
        if (seat) return seat.send(frame)
        const hello = readPlayerFrame(frame)
        if (hello?.kind !== 'control' || hello.message.type !== 'hello') throw new Error('The first frame must be a hello')
        const { build, key, create } = hello.message
        seat = this.admit((heard) => { if (!closed) wire.onmessage?.({ data: heard }) }, { build, key, create })
        if (!seat) this.waiting.push([() => wire.onclose?.(), ''])
      },
      close: () => {
        closed = true
        seat?.leave()
      },
    }
    this.waiting.push([() => wire.onopen?.(), ''])
    return wire
  }

  /** Makes the relay unreachable for one player, as when their network goes away. */
  cut(wire: Wire): void {
    wire.close()
    wire.onclose?.()
  }

  private admit(hear: (frame: string) => void, knock: Knock): Seat | null {
    const result = admit(this.members, this.kept, { type: 'hello', protocol: PROTOCOL, ...knock }, ++this.clock)
    this.kept = result.kept
    if (!result.ok) {
      hear(control({ type: 'refused', why: result.why }))
      return null
    }
    const { member } = result
    const others = this.members
    this.members = [...others, member]
    this.ears.set(member.id, hear)
    this.queue(member.id, control({ type: 'welcome', you: member.id, players: others.map(({ id }) => id), ...newsFor(member.id, this.members, result.kept) }))
    for (const { id } of others) this.queue(id, control({ type: 'joined', player: member.id }))
    const send = (frame: string): void => this.accept(member.id, frame)
    return {
      send, toAll: (body) => send(toAll(body)), toOthers: (body) => send(toOthers(body)), toOne: (player, body) => send(toOne(player, body)),
      lock: (on) => send(control({ type: 'lock', on })), leave: () => this.leave(member.id),
    }
  }

  private accept(from: number, text: string): void {
    const frame = readPlayerFrame(text)
    if (!frame || !this.ears.has(from)) throw new Error(`The relay would drop player ${from} for ${text.slice(0, 40)}`)
    if (frame.kind !== 'control') {
      if (!this.deaf) for (const id of receivers(this.members, from, frame)) this.queue(id, fromPlayer(from, frame.body))
      return
    }
    if (frame.message.type !== 'lock') return
    const kept = lock(this.members, this.kept ?? NEW_ROOM, from, frame.message.on, randomName)
    if (!kept) return
    this.kept = kept
    for (const { id } of this.members) this.queue(id, control({ type: 'room', ...newsFor(id, this.members, kept) }))
  }

  private leave(player: number): void {
    this.members = this.members.filter(({ id }) => id !== player)
    this.ears.delete(player)
    this.waiting = this.waiting.filter(([to]) => to !== player)
    for (const { id } of this.members) this.queue(id, control({ type: 'left', player, ...newsFor(id, this.members, this.kept ?? NEW_ROOM) }))
  }

  /** Pass on everything that waits, and what is sent in answer to it; or only the next `most` frames, for tests about what overtakes what. */
  deliver(most = Infinity): void {
    for (let n = 0; n < most; n++) {
      const next = this.waiting.shift()
      if (!next) return
      const [to, frame] = next
      if (typeof to === 'function') to()
      else if (this.ears.has(to)) {
        this.sent.push(frame)
        this.ears.get(to)!(frame)
      }
    }
  }

  /** How many frames wait to be passed on. */
  get backlog(): number { return this.waiting.length }
  get size(): number { return this.members.length }
  /** Forget the room, as the relay does after a month without anybody. */
  forget(): void { this.kept = null }
}

export const LAYOUT = createLayout(7)

const SETTLED: WarmUp = { settleSeconds: 1.5, waterSeconds: 2 }
/** For tests about the sky and about what players tell each other: the water need not run yet, and nothing has to lie still. It takes a third of the time. */
export const AT_ONCE: WarmUp = { settleSeconds: 0, waterSeconds: 0 }

/** One player with a simulation of their own, as the game sets it up. With a `walk`, an earlier walk goes on. */
export const walker = (settings: Partial<Settings> = {}, shovelSpot = 0, walk: SavedWalk | null = null, warmUp = SETTLED) => {
  let choices: Choices = chosen({ ...DEFAULT_SETTINGS, weatherChanges: false, ...settings })
  const sim = new Simulation(LAYOUT, choices.settings, warmUp, shovelSpot, walk)
  const said: string[] = []
  /** Seconds for which their tab was hidden. */
  let hidden = 0
  const turned: { readonly byItself: boolean; readonly atOnce: boolean }[] = []
  const goBy = (next: Choices): void => {
    choices = next
    sim.configure(choices.settings)
  }
  let seat: Seat | null = null
  let refusal: Refusal | null = null
  const shared = new SharedWorld(sim, {
    climate: () => climateNow(choices),
    onClimate: (now, atOnce) => {
      turned.push({ byItself: now.byItself, atOnce })
      goBy(followRoom(choices, now))
      if (atOnce) sim.settleEnvironment()
    },
    onArrived: (found) => said.push(found ? 'arrived' : 'nobody answered'),
    onUnheard: () => said.push('unheard'),
    // The forest runs faster than the clock on the wall: what a player may send is measured in its own time.
    now: () => (sim.time + hidden) * 1000,
  })
  const events: RoomEvents = {
    welcome: (you, players) => shared.enter(seat!, you, players),
    refused: (why) => { refusal = why },
    joined: (player) => shared.joined(player),
    left: (player) => shared.left(player),
    news: () => {},
    message: (from, body) => shared.receive(from, body),
    closed: () => shared.leave(),
  }
  const heard: GameEvent[] = []
  return {
    sim, shared, said, heard,
    /** How the weather of the room came to this player, every time. */
    turned,
    get climate() { return climateOf(choices.settings) },
    /** The same, and whether somebody chose the weather. */
    get now() { return climateNow(choices) },
    /** What the browser of this player would keep for their next walk. */
    get saved() { return toSave(choices) },
    get refusal() { return refusal },
    enter: (relay: TestRelay, knock?: Knock): boolean => {
      seat = relay.enter(events, knock)
      return seat !== null
    },
    leave: (): void => {
      seat?.leave()
      seat = null
      shared.leave()
      choices = walkAlone(choices)
    },
    /** The player moves something in the settings. */
    change: (patch: Partial<Settings>): void => {
      goBy(choose(choices, patch))
      if (choosesWeather(patch)) sim.get(Skies).choose()
      shared.changeClimate(choosesWeather(patch))
    },
    /** Browsers draw nothing in a hidden tab, so nothing moves there. Only the clock on the wall goes on. */
    hide: (seconds: number): void => { hidden += seconds },
    /** The player gives themselves another name in the settings. */
    rename: (name: string): void => goBy(choose(choices, { name })),
    step: (intent: Partial<MoveIntent> = {}, pitch = -0.6): void => {
      const full = { ...IDLE, ...intent }
      sim.step(full, pitch)
      const events = sim.takeEvents()
      heard.push(...events)
      for (const event of events) if (event.type === 'weather') goBy(followSky(choices, event))
      shared.update(full.yaw, pitch, events)
    },
  }
}
export type Walker = ReturnType<typeof walker>

/** Let time pass for all players of a room. */
export const together = (relay: TestRelay, walkers: readonly Walker[], seconds: number): void => {
  for (let t = 0; t < seconds; t += 1 / 60) {
    for (const each of walkers) each.step()
    relay.deliver()
  }
}

export const placeOf = (sim: Simulation, id: number) => sim.physics.items.get(id)!.body.translation()
/** Stand next to a thing and take it. */
export const take = ({ sim }: Walker, id: number) => {
  const { x, z } = placeOf(sim, id)
  sim.player.teleport(x, z + 0.7)
  return sim.gear.hands.take(id, placeOf(sim, id))
}
