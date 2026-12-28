import { isName } from './words'

/**
 * What travels between a player and the relay. The relay only reads the first letters of a frame:
 *
 *   player → relay   `c{…}`   control: hello, lock
 *                    `a…`     to all players, the sender included: everybody gets these in the same order
 *                    `o…`     to all others
 *                    `t2…`    to player 2 only
 *   relay → player   `c{…}`   control: welcome, refused, joined, left, room
 *                    `m2…`    from player 2
 *
 * What comes after the letters is between the players (see `messages.ts`); the relay never looks into it.
 *
 * 2: passwords have four words. Pages from before take them for nonsense, and would lock a room without a word of why.
 */
export const PROTOCOL = 2
export const MOST_PLAYERS = 4
/** Characters in one frame, and what one player may send: frames and characters per second, with room for a burst. */
export const LIMITS = { frame: 64_000, frames: 240, characters: 600_000, burstSeconds: 3 } as const
/** Wrong passwords before the room takes none at all for a while, milliseconds. */
export const TRIES = { most: 5, within: 10 * 60_000 } as const
/** An empty room is forgotten after this long, milliseconds. */
export const KEPT_EMPTY = 30 * 24 * 3600_000

export interface Hello {
  readonly type: 'hello'
  readonly protocol: number
  /** Players with different builds of the game would walk in different forests. */
  readonly build: string
  readonly key: string | null
  /** The room must be a new one: its name was made up a moment ago. */
  readonly create: boolean
}
export interface Lock { readonly type: 'lock'; readonly on: boolean }
export type FromPlayer = Hello | Lock

export const REFUSALS = ['full', 'password', 'tries', 'build', 'protocol', 'taken'] as const
export type Refusal = (typeof REFUSALS)[number]

/** How the room is at the moment. The password is only told to the host. */
export interface RoomNews { readonly host: number; readonly locked: boolean; readonly key: string | null }
export type FromRelay =
  | ({ readonly type: 'welcome'; readonly you: number; readonly players: readonly number[] } & RoomNews)
  | { readonly type: 'refused'; readonly why: Refusal }
  | { readonly type: 'joined'; readonly player: number }
  | ({ readonly type: 'left'; readonly player: number } & RoomNews)
  | ({ readonly type: 'room' } & RoomNews)

export type PlayerFrame =
  | { readonly kind: 'control'; readonly message: FromPlayer }
  | { readonly kind: 'all' | 'others'; readonly body: string }
  | { readonly kind: 'to'; readonly to: number; readonly body: string }
export type RelayFrame =
  | { readonly kind: 'control'; readonly message: FromRelay }
  | { readonly kind: 'from'; readonly from: number; readonly body: string }

export const control = (message: FromPlayer | FromRelay): string => `c${JSON.stringify(message)}`
export const toAll = (body: string): string => `a${body}`
export const toOthers = (body: string): string => `o${body}`
export const toOne = (player: number, body: string): string => `t${player}${body}`
export const fromPlayer = (player: number, body: string): string => `m${player}${body}`

type Raw = Readonly<Record<string, unknown>>
const record = (text: string): Raw | null => {
  try {
    const value: unknown = JSON.parse(text)
    return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Raw) : null
  } catch {
    return null
  }
}

export const isPlayer = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 0 && (value as number) < MOST_PLAYERS
const digit = (letter: string | undefined): number | null => (letter !== undefined && isPlayer(Number(letter)) && /^\d$/.test(letter) ? Number(letter) : null)
const keyOf = (value: unknown): string | null | undefined => (value === null ? null : isName(value) ? value : undefined)

const parseFromPlayer = (text: string): FromPlayer | null => {
  const raw = record(text)
  if (raw?.type === 'lock' && typeof raw.on === 'boolean') return { type: 'lock', on: raw.on }
  if (raw?.type !== 'hello') return null
  const key = keyOf(raw.key)
  if (!Number.isInteger(raw.protocol) || typeof raw.build !== 'string' || raw.build.length > 40 || key === undefined || typeof raw.create !== 'boolean') return null
  return { type: 'hello', protocol: raw.protocol as number, build: raw.build, key, create: raw.create }
}

const news = (raw: Raw): RoomNews | null => {
  const key = keyOf(raw.key)
  return isPlayer(raw.host) && typeof raw.locked === 'boolean' && key !== undefined ? { host: raw.host, locked: raw.locked, key } : null
}

const parseFromRelay = (text: string): FromRelay | null => {
  const raw = record(text)
  if (!raw) return null
  if (raw.type === 'refused') return (REFUSALS as readonly unknown[]).includes(raw.why) ? { type: 'refused', why: raw.why as Refusal } : null
  if (raw.type === 'joined') return isPlayer(raw.player) ? { type: 'joined', player: raw.player } : null
  const room = news(raw)
  if (!room) return null
  if (raw.type === 'room') return { type: 'room', ...room }
  if (raw.type === 'left') return isPlayer(raw.player) ? { type: 'left', player: raw.player, ...room } : null
  if (raw.type !== 'welcome' || !isPlayer(raw.you) || !Array.isArray(raw.players) || raw.players.length > MOST_PLAYERS || !raw.players.every(isPlayer)) return null
  return { type: 'welcome', you: raw.you, players: raw.players, ...room }
}

/** What a player sent, or null for anything the relay must not pass on. */
export const readPlayerFrame = (frame: string): PlayerFrame | null => {
  if (frame.length > LIMITS.frame) return null
  const [letter, rest] = [frame[0], frame.slice(1)]
  if (letter === 'a') return { kind: 'all', body: rest }
  if (letter === 'o') return { kind: 'others', body: rest }
  if (letter === 't') {
    const to = digit(rest[0])
    return to === null ? null : { kind: 'to', to, body: rest.slice(1) }
  }
  const message = letter === 'c' ? parseFromPlayer(rest) : null
  return message && { kind: 'control', message }
}

/** What the relay sent, or null for anything that makes no sense. */
export const readRelayFrame = (frame: string): RelayFrame | null => {
  const [letter, rest] = [frame[0], frame.slice(1)]
  if (letter === 'm') {
    const from = digit(rest[0])
    return from === null ? null : { kind: 'from', from, body: rest.slice(1) }
  }
  const message = letter === 'c' ? parseFromRelay(rest) : null
  return message && { kind: 'control', message }
}
