import { invitationUrl, roomAddress, type Invitation } from '../net/invitation'
import { RoomSocket, type RoomEvents, type Wire } from '../net/room'
import type { Refusal, RoomNews } from '../net/wire'
import { randomName } from '../net/words'
import { SharedWorld, type SharedHooks } from './shared/sharedWorld'
import type { GameEvent, Simulation } from './simulation'

/** Why the player is not in the room they wanted. */
export type RoomProblem = Refusal | 'unreachable' | 'lost' | 'silent'
/** What the player should hear about. */
export type RoomEvent = 'started' | 'entered' | 'joined' | 'left' | 'lost' | 'host'

export interface RoomState {
  readonly status: 'alone' | 'entering' | 'together'
  readonly name: string | null
  /** Walkers in the room, this one included. */
  readonly players: number
  /** The one who is in the room longest decides about the password. */
  readonly isHost: boolean
  readonly locked: boolean
  /** The password, for whoever knows it: the host, and those who came in with it. */
  readonly key: string | null
  readonly problem: RoomProblem | null
}
const ALONE: RoomState = Object.freeze({ status: 'alone', name: null, players: 1, isHost: false, locked: false, key: null, problem: null })

/** Milliseconds to wait for the relay, for the next piece of what the forest is like, and for all of it from one player. */
const PATIENCE = { relay: 10_000, answer: 5_000, whole: 90_000 } as const
/** A name that is made up may be taken, once in a blue moon. */
const NAMES_TO_TRY = 4

export interface RoomsHooks extends Pick<SharedHooks, 'climate' | 'onClimate' | 'now'> {
  /** Opens the way to an address of the relay. */
  readonly open: (url: string) => Wire
  readonly onChange: (state: RoomState) => void
  readonly onEvent: (event: RoomEvent) => void
}

interface Knocking { readonly create: boolean; readonly triesLeft: number; readonly key: string | null; readonly done: (entered: boolean) => void }

/** Walking alone, or in a room with others: starting, entering and leaving rooms. */
export class Rooms {
  readonly shared: SharedWorld
  private socket: RoomSocket | null = null
  private current = ALONE
  private me = 0
  private knocking: Knocking | null = null
  private timer: ReturnType<typeof setTimeout> | null = null
  /** The others in the room as the relay knows them: more than are heard, if somebody is not listened to any more. */
  private present = 0
  /** How long the player who is asked now has been telling, milliseconds. */
  private told = 0

  constructor(sim: Simulation, private readonly relay: string, private readonly build: string, private readonly hooks: RoomsHooks) {
    this.shared = new SharedWorld(sim, {
      climate: hooks.climate, onClimate: hooks.onClimate, now: hooks.now, onArrived: (found) => this.arrived(found), onUnheard: () => this.unheard(),
    })
  }

  get state(): RoomState { return this.current }

  /** The address that brings somebody else into this room. */
  invitation(href: string): string | null {
    const { name, key, locked } = this.current
    return name === null ? null : invitationUrl(href, { room: name, key: locked ? key : null })
  }

  get asInvitation(): Invitation | null { return this.current.name === null ? null : { room: this.current.name, key: this.current.locked ? this.current.key : null } }

  private set(state: RoomState): void {
    this.current = state
    this.hooks.onChange(state)
  }

  private wait(milliseconds: number, then: () => void): void {
    if (this.timer !== null) clearTimeout(this.timer)
    this.timer = setTimeout(then, milliseconds)
  }

  private stopWaiting(): void {
    if (this.timer !== null) clearTimeout(this.timer)
    this.timer = null
  }

  /** Open a new room around the forest as it is. Resolves to whether that worked. */
  start(): Promise<boolean> { return new Promise((done) => this.knock(randomName(), { create: true, triesLeft: NAMES_TO_TRY, key: null, done })) }

  /** Enter a room that somebody else has opened. The forest becomes theirs. */
  join({ room, key }: Invitation): Promise<boolean> { return new Promise((done) => this.knock(room, { create: false, triesLeft: 0, key, done })) }

  private knock(name: string, knocking: Knocking): void {
    this.quit()
    this.knocking = knocking
    this.set({ ...ALONE, status: 'entering', name })
    try {
      this.socket = new RoomSocket(this.hooks.open(roomAddress(this.relay, name)), { build: this.build, key: knocking.key, create: knocking.create }, this.events())
    } catch {
      return this.fail('unreachable')
    }
    this.wait(PATIENCE.relay, () => this.fail('unreachable'))
  }

  private events(): RoomEvents {
    return {
      welcome: (you, players, news) => this.welcome(you, players, news),
      refused: (why) => this.refused(why),
      joined: (player) => {
        this.present++
        this.shared.joined(player)
        this.set({ ...this.current, players: this.shared.players.length + 1 })
        this.hooks.onEvent('joined')
      },
      left: (player, news) => {
        this.present = Math.max(0, this.present - 1)
        this.shared.left(player)
        this.hooks.onEvent('left')
        this.news(news)
      },
      news: (news) => this.news(news),
      message: (from, body) => this.shared.receive(from, body),
      closed: () => this.fail(this.current.status === 'together' ? 'lost' : 'unreachable'),
    }
  }

  private welcome(you: number, players: readonly number[], news: RoomNews): void {
    if (!this.socket) return
    this.me = you
    this.present = players.length
    this.stopWaiting()
    this.news(news)
    this.shared.enter(this.socket, you, players)
    // With others there, the player is in the room once somebody has told what the forest is like.
    this.told = 0
    if (this.shared.isWaiting) this.watchAnswer()
  }

  private watchAnswer(): void {
    const [of, parts] = [this.shared.asking, this.shared.received]
    this.wait(PATIENCE.answer, () => {
      if (!this.shared.isWaiting) return
      const same = this.shared.asking === of
      this.told = same ? this.told + PATIENCE.answer : 0
      // No more of the answer, or an answer without end: somebody else may know.
      if (same && (this.shared.received === parts || this.told >= PATIENCE.whole)) {
        this.told = 0
        this.shared.askAnother()
      }
      if (this.shared.isWaiting) this.watchAnswer()
    })
  }

  /** Somebody is not listened to any more. If that was the last one, there is no room left to walk in. */
  private unheard(): void {
    if (this.current.status !== 'alone' && this.present > 0 && this.shared.players.length === 0) this.fail('lost')
  }

  private arrived(found: boolean): void {
    this.stopWaiting()
    if (!found) return this.fail('silent')
    const knocking = this.knocking
    this.knocking = null
    this.set({ ...this.current, status: 'together', players: this.shared.players.length + 1 })
    this.hooks.onEvent(knocking?.create ? 'started' : 'entered')
    knocking?.done(true)
  }

  private news({ host, locked, key }: RoomNews): void {
    const wasHost = this.current.isHost
    // Whoever came in with the password still knows it. A new one is only told to the host.
    const known = key ?? (locked && this.current.locked ? this.current.key : locked ? this.knocking?.key ?? null : null)
    this.set({ ...this.current, players: this.shared.players.length + 1, isHost: host === this.me, locked, key: known })
    if (!wasHost && this.current.isHost && this.current.status === 'together') this.hooks.onEvent('host')
  }

  private refused(why: Refusal): void {
    const { knocking } = this
    if (why === 'taken' && knocking && knocking.triesLeft > 1) return this.knock(randomName(), { ...knocking, triesLeft: knocking.triesLeft - 1 })
    this.fail(why)
  }

  private fail(problem: RoomProblem): void {
    const { knocking } = this
    this.quit()
    this.set({ ...ALONE, problem })
    if (problem === 'lost') this.hooks.onEvent('lost')
    knocking?.done(false)
  }

  private quit(): void {
    this.stopWaiting()
    this.socket?.close()
    this.socket = this.knocking = null
    this.shared.leave()
  }

  /** Walk on alone. The forest stays as it is. */
  leave(): void {
    const { knocking } = this
    this.quit()
    this.set(ALONE)
    knocking?.done(false)
  }

  /** The host puts a password on the room, or takes it off. */
  lock(on: boolean): void { if (this.current.isHost) this.socket?.lock(on) }

  update(yaw: number, pitch: number, events: readonly GameEvent[]): void { this.shared.update(yaw, pitch, events) }
}
