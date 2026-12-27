import { MOST_PLAYERS, PROTOCOL, TRIES, type Hello, type PlayerFrame, type Refusal, type RoomNews } from './wire'

/**
 * The rules of a room, without sockets or storage: who may come in, who is the host, who gets which frame.
 * The relay in `server/` and the one in the tests both follow them.
 */
export interface Member {
  readonly id: number
  /** When they came in, milliseconds. The one who is there longest is the host. */
  readonly since: number
  readonly build: string
}

/** What a room remembers, also while nobody is in it. */
export interface Kept {
  readonly key: string | null
  /** Wrong passwords, and when the first of them came. */
  readonly fails: number
  readonly failsSince: number
}
export const NEW_ROOM: Kept = Object.freeze({ key: null, fails: 0, failsSince: 0 })

export type Admission =
  | { readonly ok: true; readonly member: Member; readonly kept: Kept }
  /** `kept` is null for a room that still does not exist. */
  | { readonly ok: false; readonly why: Refusal; readonly kept: Kept | null }

/** Takes as long for a wrong first letter as for a wrong last one, so the time tells nothing about the password. */
const sameText = (a: string, b: string): boolean => {
  let difference = a.length ^ b.length
  for (let i = 0; i < Math.max(a.length, b.length); i++) difference |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0)
  return difference === 0
}

/** The password is right, wrong, or nobody is heard at the moment because too many were wrong. */
const tryKey = (kept: Kept, key: string | null, now: number): { readonly why: Refusal | null; readonly kept: Kept } => {
  if (kept.key === null) return { why: null, kept }
  const recent = kept.fails > 0 && now - kept.failsSince < TRIES.within
  if (recent && kept.fails >= TRIES.most) return { why: 'tries', kept }
  if (key !== null && sameText(key, kept.key)) return { why: null, kept: { ...kept, fails: 0, failsSince: 0 } }
  return { why: 'password', kept: recent ? { ...kept, fails: kept.fails + 1 } : { ...kept, fails: 1, failsSince: now } }
}

/** Somebody knocks. `kept` is null for a room that nobody has been in for a month, or ever. */
export const admit = (members: readonly Member[], kept: Kept | null, hello: Hello, now: number): Admission => {
  if (hello.protocol !== PROTOCOL) return { ok: false, why: 'protocol', kept }
  if (hello.create && (kept !== null || members.length > 0)) return { ok: false, why: 'taken', kept }
  const tried = tryKey(kept ?? NEW_ROOM, hello.key, now)
  if (tried.why) return { ok: false, why: tried.why, kept: tried.kept }
  if (members.length >= MOST_PLAYERS) return { ok: false, why: 'full', kept: tried.kept }
  if (members.some(({ build }) => build !== hello.build)) return { ok: false, why: 'build', kept: tried.kept }
  const id = Array.from({ length: MOST_PLAYERS }, (_, n) => n).find((n) => members.every((member) => member.id !== n))!
  return { ok: true, member: { id, since: now, build: hello.build }, kept: tried.kept }
}

/** The one who has been in the room longest. With nobody there: 0. */
export const hostOf = (members: readonly Member[]): number =>
  members.reduce<Member | null>((host, member) => (!host || member.since < host.since || (member.since === host.since && member.id < host.id) ? member : host), null)?.id ?? 0

/** The state of the room as one player may know it. */
export const newsFor = (player: number, members: readonly Member[], kept: Kept): RoomNews => {
  const host = hostOf(members)
  return { host, locked: kept.key !== null, key: player === host ? kept.key : null }
}

/** The host puts a password on the room or takes it off. Null if this player may not. */
export const lock = (members: readonly Member[], kept: Kept, player: number, on: boolean, makeKey: () => string): Kept | null => {
  if (player !== hostOf(members) || !members.some(({ id }) => id === player)) return null
  if (on === (kept.key !== null)) return kept
  return { key: on ? makeKey() : null, fails: 0, failsSince: 0 }
}

/** Who gets a frame that a player sent. */
export const receivers = (members: readonly Member[], from: number, frame: Exclude<PlayerFrame, { kind: 'control' }>): readonly number[] => {
  const ids = members.map(({ id }) => id)
  if (frame.kind === 'to') return ids.filter((id) => id === frame.to && id !== from)
  return frame.kind === 'all' ? ids : ids.filter((id) => id !== from)
}

/** What one player may send per second is counted in a bucket that fills up again. */
export interface Bucket { readonly frames: number; readonly characters: number; readonly at: number }
export interface Allowance { readonly frames: number; readonly characters: number; readonly burstSeconds: number }

export const fullBucket = (allowance: Allowance, now: number): Bucket =>
  ({ frames: allowance.frames * allowance.burstSeconds, characters: allowance.characters * allowance.burstSeconds, at: now })

/** Takes one frame out of the bucket. Null if it does not fit: this player sends too much. */
export const spend = (bucket: Bucket, allowance: Allowance, length: number, now: number): Bucket | null => {
  const seconds = Math.max(0, now - bucket.at) / 1000
  const full = fullBucket(allowance, now)
  const frames = Math.min(full.frames, bucket.frames + seconds * allowance.frames) - 1
  const characters = Math.min(full.characters, bucket.characters + seconds * allowance.characters) - length
  return frames < 0 || characters < 0 ? null : { frames, characters, at: now }
}
