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

/** One player's way into one room. It is not opened again once it is closed: whoever wants back in knocks anew. */
export class RoomSocket implements Link {
  private open = false
  private done = false

  constructor(private readonly wire: Wire, knock: Knock, private readonly events: RoomEvents) {
    wire.onopen = () => {
      this.open = true
      wire.send(control({ type: 'hello', protocol: PROTOCOL, ...knock }))
    }
    wire.onmessage = ({ data }) => { if (typeof data === 'string' && !this.done) dispatch(data, events) }
    wire.onclose = wire.onerror = () => this.end()
  }

  private end(): void {
    if (this.done) return
    this.done = true
    this.events.closed()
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
    this.done = true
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
