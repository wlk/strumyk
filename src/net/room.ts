import type { Link } from './link'
import { control, PROTOCOL, readRelayFrame, toAll, toOne, toOthers, type Refusal, type RoomNews } from './wire'

/** What can happen to a player in a room. */
export interface RoomEvents {
  welcome(you: number, players: readonly number[], news: RoomNews): void
  refused(why: Refusal): void
  joined(player: number): void
  left(player: number, news: RoomNews): void
  news(news: RoomNews): void
  message(from: number, body: string): void
  /** The way to the room is gone, for whatever reason. */
  closed(): void
}

/** What a frame from the relay means. Frames that make no sense are dropped. */
export const dispatch = (frame: string, events: RoomEvents): void => {
  const read = readRelayFrame(frame)
  if (!read) return
  if (read.kind === 'from') return events.message(read.from, read.body)
  const { message } = read
  const news = 'host' in message ? { host: message.host, locked: message.locked, key: message.key } : null
  if (message.type === 'welcome') events.welcome(message.you, message.players, news!)
  else if (message.type === 'refused') events.refused(message.why)
  else if (message.type === 'joined') events.joined(message.player)
  else if (message.type === 'left') events.left(message.player, news!)
  else events.news(news!)
}

/** The part of a WebSocket that a room needs: the browser has one, the tests make their own. */
export interface Wire {
  send(frame: string): void
  close(): void
  onopen: (() => void) | null
  onmessage: ((event: { readonly data: unknown }) => void) | null
  onclose: (() => void) | null
  onerror: (() => void) | null
}

export interface Knock { readonly build: string; readonly key: string | null; readonly create: boolean }

/** Most frames that are kept for a listener who is not there yet. A room that says more before the walk has begun is given up. */
const MOST_KEPT = 4000

/**
 * One player's way into one room. It is not opened again once it is closed: whoever wants back in knocks anew.
 * Without `events` it knocks all the same, and keeps what it hears for the one who listens later: who is in a room
 * has to be known before there is a forest to walk in.
 */
export class RoomSocket implements Link {
  /** How many others are in the room, as soon as the relay has said so. Null if it lets nobody in or does not answer. */
  readonly others: Promise<number | null>
  private open = false
  private done = false
  /** The way closed while nobody listened. */
  private ended = false
  /** This player closed it. */
  private left = false
  /** What was heard while nobody listened, in its order. Filled in place: it can be thousands of frames. */
  private kept: string[] = []
  private answered = false
  private greet: (others: number | null) => void = () => {}

  constructor(private readonly wire: Wire, knock: Knock, private events: RoomEvents | null = null) {
    this.others = new Promise((resolve) => { this.greet = resolve })
    wire.onopen = () => {
      // Nobody says hello on a way that was given up.
      if (this.done) return
      this.open = true
      wire.send(control({ type: 'hello', protocol: PROTOCOL, ...knock }))
    }
    wire.onmessage = ({ data }) => { if (typeof data === 'string' && !this.done) this.hear(data) }
    wire.onclose = wire.onerror = () => this.end()
  }

  private hear(frame: string): void {
    if (!this.answered) this.lookFor(frame)
    if (this.events) return dispatch(frame, this.events)
    if (this.kept.length >= MOST_KEPT) return this.giveUp()
    this.kept.push(frame)
  }

  /** The first word of the relay says whether the player is in, and with whom. */
  private lookFor(frame: string): void {
    const read = readRelayFrame(frame)
    if (read?.kind !== 'control' || (read.message.type !== 'welcome' && read.message.type !== 'refused')) return
    const { message } = read
    this.answer(message.type === 'welcome' ? message.players.filter((id) => id !== message.you).length : null)
  }

  private answer(others: number | null): void {
    this.answered = true
    this.greet(others)
  }

  /** From here on `events` hears what happens in the room, beginning with all that happened before. */
  listen(events: RoomEvents): void {
    this.events = events
    const kept = this.kept
    this.kept = []
    for (const frame of kept) {
      // The listener may have heard enough, and left.
      if (this.left) return
      dispatch(frame, events)
    }
    if (this.ended && !this.left) events.closed()
  }

  private end(): void {
    if (this.done) return
    this.done = true
    this.answer(null)
    if (this.events) this.events.closed()
    else this.ended = true
  }

  /** Nobody waits for this room any longer. Whoever listens later hears that it is closed. */
  giveUp(): void {
    try {
      this.wire.close()
    } catch {
      // It was closed already.
    }
    this.end()
  }

  private send(frame: string): void {
    if (!this.open || this.done) return
    try {
      this.wire.send(frame)
    } catch {
      // A socket that takes nothing any more is a closed one.
      this.end()
    }
  }

  toAll(body: string): void { this.send(toAll(body)) }
  toOthers(body: string): void { this.send(toOthers(body)) }
  toOne(player: number, body: string): void { this.send(toOne(player, body)) }
  lock(on: boolean): void { this.send(control({ type: 'lock', on })) }

  /** Leave. Nothing is heard from this room afterwards, not even that it is closed. */
  close(): void {
    this.done = this.left = true
    this.answer(null)
    try {
      this.wire.close()
    } catch {
      // It was closed already.
    }
  }
}

/** The way to a relay in a browser. */
export const openWire = (url: string): Wire => {
  const socket = new WebSocket(url)
  const wire: Wire = { send: (frame) => socket.send(frame), close: () => socket.close(), onopen: null, onmessage: null, onclose: null, onerror: null }
  socket.onopen = () => wire.onopen?.()
  socket.onmessage = ({ data }) => wire.onmessage?.({ data })
  socket.onclose = () => wire.onclose?.()
  socket.onerror = () => wire.onerror?.()
  return wire
}
