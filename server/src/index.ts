import { DurableObject } from 'cloudflare:workers'
import { admit, fullBucket, lock, NEW_ROOM, newsFor, receivers, spend, type Bucket, type Kept, type Member } from '../../src/net/relay'
import { control, fromPlayer, KEPT_EMPTY, LIMITS, readPlayerFrame, type Hello } from '../../src/net/wire'
import { isName, randomName } from '../../src/net/words'

export interface Env {
  readonly ROOMS: DurableObjectNamespace<Room>
  /** Counts how often one address knocks. */
  readonly KNOCKS: RateLimit
  /** Pages that may open rooms, separated by commas. `*` lets every page in, for development. */
  readonly ORIGINS: string
  /** Names the code that runs here, so that `tools/publish_relay.sh` publishes it only when it has changed. */
  readonly SOURCE?: string
}

/** How long a name may be is up to `isName`, so that there is one rule for it. */
const ROOM_PATH = /^\/rooms\/([a-z-]+)$/
/** Sockets that have not said hello yet are counted too, so nobody can fill a room with silence. */
const MOST_WAITING = 4
const STORED = 'room'
/** Close codes of WebSockets: all is well, this is not allowed, this is too long. */
const CLOSE = { normal: 1000, policy: 1008, tooBig: 1009 } as const

const isAllowed = (origin: string | null, allowed: string): boolean => {
  const pages = allowed.split(',').map((page) => page.trim()).filter(Boolean)
  return pages.includes('*') || (origin !== null && pages.includes(origin))
}

export default {
  async fetch(request, env): Promise<Response> {
    const { pathname } = new URL(request.url)
    if (pathname === '/') return new Response(`Strumyk: rooms for walking together.\n${env.SOURCE ? `Source: ${env.SOURCE}\n` : ''}`)
    const name = ROOM_PATH.exec(pathname)?.[1]
    if (!isName(name)) return new Response('No such place.\n', { status: 404 })
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return new Response('Rooms are entered through a WebSocket.\n', { status: 426 })
    if (!isAllowed(request.headers.get('Origin'), env.ORIGINS)) return new Response('Not from this page.\n', { status: 403 })
    // Nobody needs to knock more often than this, except to guess names and passwords or to keep rooms busy.
    const { success } = await env.KNOCKS.limit({ key: request.headers.get('CF-Connecting-IP') ?? 'unknown' })
    if (!success) return new Response('Too many knocks. Try again in a minute.\n', { status: 429 })
    return env.ROOMS.get(env.ROOMS.idFromName(name)).fetch(request)
  },
} satisfies ExportedHandler<Env>

/** What a socket carries along, also while the room sleeps between two frames. */
interface Tag { readonly member: Member | null; readonly since: number }

const tagOf = (socket: WebSocket): Tag => (socket.deserializeAttachment() as Tag | null) ?? { member: null, since: 0 }

/**
 * One room: passes frames between up to four players and knows nothing about the game.
 * The rules are in `src/net/relay.ts`. Only the password is stored, and only until the room has been empty for a month.
 */
export class Room extends DurableObject<Env> {
  /** Lost whenever the room sleeps, which only happens when nobody sends anything. */
  private readonly buckets = new Map<WebSocket, Bucket>()
  /** Who is in the room, by number. Worked out again after a sleep. */
  private seats: Map<number, WebSocket> | null = null

  override async fetch(): Promise<Response> {
    // A socket that was closed from here stays in the list until the other side agrees: it does not count.
    const waiting = this.ctx.getWebSockets()
      .filter((socket) => socket.readyState === WebSocket.READY_STATE_OPEN && !tagOf(socket).member)
      .sort((a, b) => tagOf(a).since - tagOf(b).since)
    // Those who have been silent longest make room.
    for (const socket of waiting.slice(0, Math.max(0, waiting.length - MOST_WAITING + 1))) this.close(socket, CLOSE.policy, 'Nothing was said')
    const { 0: client, 1: server } = new WebSocketPair()
    this.ctx.acceptWebSocket(server)
    server.serializeAttachment({ member: null, since: Date.now() } satisfies Tag)
    return new Response(null, { status: 101, webSocket: client })
  }

  private sockets(): Map<number, WebSocket> {
    this.seats ??= new Map(this.ctx.getWebSockets().flatMap((socket) => {
      const { member } = tagOf(socket)
      return member ? [[member.id, socket] as const] : []
    }))
    return this.seats
  }

  private members(): readonly Member[] { return [...this.sockets().values()].map((socket) => tagOf(socket).member!) }

  private async kept(): Promise<Kept | null> { return (await this.ctx.storage.get<Kept>(STORED)) ?? null }

  private close(socket: WebSocket, code: number, reason: string): void {
    this.buckets.delete(socket)
    try {
      socket.close(code, reason)
    } catch {
      // It was gone already.
    }
  }

  /** Somebody who breaks the rules is out at once, and the others are told: the close of their socket may come much later. */
  private async drop(socket: WebSocket, code: number, reason: string): Promise<void> {
    await this.leave(socket)
    this.close(socket, code, reason)
  }

  private send(socket: WebSocket, frame: string): void {
    try {
      socket.send(frame)
    } catch {
      // A player who cannot be reached leaves by themselves: the close arrives next.
    }
  }

  override async webSocketMessage(socket: WebSocket, message: string | ArrayBuffer): Promise<void> {
    if (typeof message !== 'string') return this.drop(socket, CLOSE.policy, 'Only text')
    if (message.length > LIMITS.frame) return this.drop(socket, CLOSE.tooBig, 'Too long')
    const now = Date.now()
    const bucket = spend(this.buckets.get(socket) ?? fullBucket(LIMITS, now), LIMITS, message.length, now)
    if (!bucket) return this.drop(socket, CLOSE.policy, 'Too much at once')
    this.buckets.set(socket, bucket)
    const frame = readPlayerFrame(message)
    if (!frame) return this.drop(socket, CLOSE.policy, 'Not understood')
    const { member } = tagOf(socket)
    if (frame.kind === 'control') {
      if (frame.message.type === 'hello') await this.greet(socket, member, frame.message, now)
      else if (member) await this.lock(member, frame.message.on)
      return
    }
    if (!member) return this.drop(socket, CLOSE.policy, 'Say hello first')
    const sockets = this.sockets()
    const passedOn = fromPlayer(member.id, frame.body)
    for (const id of receivers(this.members(), member.id, frame)) this.send(sockets.get(id)!, passedOn)
  }

  private async greet(socket: WebSocket, already: Member | null, hello: Hello, now: number): Promise<void> {
    if (already) return this.drop(socket, CLOSE.policy, 'Hello was said before')
    const before = await this.kept()
    const others = this.members()
    const result = admit(others, before, hello, now)
    if (result.kept && result.kept !== before) await this.ctx.storage.put(STORED, result.kept)
    if (!result.ok) {
      this.send(socket, control({ type: 'refused', why: result.why }))
      return this.close(socket, CLOSE.normal, result.why)
    }
    const { member, kept } = result
    socket.serializeAttachment({ member, since: now } satisfies Tag)
    this.sockets().set(member.id, socket)
    // Should the room ever miss that everybody left, it looks again after a month.
    await this.ctx.storage.setAlarm(now + KEPT_EMPTY)
    this.send(socket, control({ type: 'welcome', you: member.id, players: others.map(({ id }) => id), ...newsFor(member.id, [...others, member], kept) }))
    for (const { id } of others) this.send(this.sockets().get(id)!, control({ type: 'joined', player: member.id }))
  }

  private async lock(member: Member, on: boolean): Promise<void> {
    const members = this.members()
    const before = (await this.kept()) ?? NEW_ROOM
    const kept = lock(members, before, member.id, on, randomName)
    if (!kept) return
    if (kept !== before) await this.ctx.storage.put(STORED, kept)
    for (const [id, socket] of this.sockets()) this.send(socket, control({ type: 'room', ...newsFor(id, members, kept) }))
  }

  private async leave(socket: WebSocket): Promise<void> {
    const { member, since } = tagOf(socket)
    this.buckets.delete(socket)
    if (!member || this.sockets().get(member.id) !== socket) return
    this.sockets().delete(member.id)
    // Also for a room that wakes up later, this socket is nobody's any more.
    socket.serializeAttachment({ member: null, since } satisfies Tag)
    const members = this.members()
    if (members.length === 0) {
      await this.ctx.storage.setAlarm(Date.now() + KEPT_EMPTY)
      return
    }
    const kept = (await this.kept()) ?? NEW_ROOM
    for (const [id, other] of this.sockets()) this.send(other, control({ type: 'left', player: member.id, ...newsFor(id, members, kept) }))
  }

  override async webSocketClose(socket: WebSocket, code: number, reason: string): Promise<void> {
    await this.leave(socket)
    // 1005 and 1006 only say that no code came: they cannot be sent back.
    this.close(socket, code === 1005 || code === 1006 ? CLOSE.normal : code, reason)
  }

  override async webSocketError(socket: WebSocket): Promise<void> {
    await this.leave(socket)
    this.close(socket, CLOSE.policy, 'Broken')
  }

  /** Nobody came for a month: the name is free again, and the password is gone. */
  override async alarm(): Promise<void> {
    if (this.members().length > 0) await this.ctx.storage.setAlarm(Date.now() + KEPT_EMPTY)
    else await this.ctx.storage.deleteAll()
  }
}
