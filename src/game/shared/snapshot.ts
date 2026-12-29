import { packCells, packFloats, unpackCells, unpackFloats } from '../../net/pack'
import { MOST_PLAYERS } from '../../net/wire'
import { MOST_LUMPS, type Lump } from '../../world/daub'
import type { GroundEdits } from '../../world/ground'
import { WORLD } from '../../world/stream'
import { lumpRow, parseLumps } from '../lumpRow'
import type { Ledger, Thing } from './ledger'
import { encodeClimate, encodeThing, MOST, parseClimate, parseThing, type RoomClimate, type ThingState } from './messages'
import { bit, Row } from './row'

/** How the forest differs from an untouched one, for a player who arrives later. The forest itself is the same for everybody. */
export interface Snapshot extends RoomClimate {
  /** The last of the messages that add up which went into this, for every player who sent some. */
  readonly seen: ReadonlyMap<number, number>
  readonly ledger: Ledger
  readonly things: readonly ThingState[]
  readonly ground: GroundEdits
  /** Soil that sticks to wood and stones. */
  readonly mud: readonly Lump[]
  /** Seconds since the jackdaws flew up, or null while they sit. */
  readonly birdsUp: number | null
  /** Rain that stands on the ground, metres: all puddles follow from it. */
  readonly rain: number
  /** Where the player stands who tells: the place to meet. */
  readonly spot: { readonly x: number; readonly z: number }
}

/** Letters in one piece of a snapshot: a piece has to fit into a frame of the relay. */
export const PART = 48_000
/** No forest has more loose things than this, nobody digs more cells, and there is never more rain on the ground, metres. */
const AT_MOST = { things: 200_000, cells: 4_000_000, rain: 1 } as const
const NOBODY = -1

const person = (player: number | null): number => player ?? NOBODY

export const writeSnapshot = ({ climate, byItself, seen, ledger, things, ground, mud, birdsUp, rain, spot }: Snapshot): string => JSON.stringify([
  encodeClimate(climate), [...seen].flat(), [...ledger].flatMap(([id, { owner, holder, packedBy }]) => [id, person(owner), person(holder), person(packedBy)]),
  things.map(encodeThing), packCells(ground.cells), packFloats(ground.deltas), birdsUp ?? NOBODY, spot.x, spot.z, mud.map(lumpRow), rain, bit(byItself),
])

export const inParts = (text: string): readonly string[] =>
  Array.from({ length: Math.max(1, Math.ceil(text.length / PART)) }, (_, n) => text.slice(n * PART, (n + 1) * PART))

const readSeen = (row: Row): ReadonlyMap<number, number> => {
  const seen = new Map<number, number>()
  while (row.left > 0) seen.set(row.whole(0, MOST_PLAYERS - 1), row.whole(0, MOST.count))
  return seen
}

const readLedger = (row: Row): Ledger => {
  const ledger = new Map<number, Thing>()
  const who = (): number | null => { const player = row.whole(NOBODY, MOST_PLAYERS - 1); return player === NOBODY ? null : player }
  if (row.left % 4 !== 0 || row.left / 4 > AT_MOST.things) row.ok = false
  while (row.ok && row.left > 0) ledger.set(row.whole(0, MOST.id), { owner: who(), holder: who(), packedBy: who() })
  return ledger
}

/** What another player says the forest is like, or null if any of it makes no sense. */
export const readSnapshot = (text: string): Snapshot | null => {
  let values: unknown
  try {
    values = JSON.parse(text)
  } catch {
    return null
  }
  if (!Array.isArray(values)) return null
  const row = new Row(values)
  const [climate, seen, ledger] = [row.inner(), row.inner(), row.inner()]
  const things = row.next()
  const [cells, deltas] = [unpackCells(row.next()), unpackFloats(row.next())]
  const birds = row.number(NOBODY, 1e7)
  // Whoever answers may stand anywhere, also far away from the stream.
  const spot = { x: row.number(WORLD.minX, WORLD.maxX), z: row.number(-WORLD.farHalfZ, WORLD.farHalfZ) }
  const mud = parseLumps(row.next(), MOST_LUMPS)
  const [rain, byItself] = [row.number(0, AT_MOST.rain), row.flag()]
  if (!mud) return null
  if (!climate || !seen || !ledger || !Array.isArray(things) || things.length > AT_MOST.things || !cells || !deltas || cells.length !== deltas.length || cells.length > AT_MOST.cells) return null
  const parsed = { climate: parseClimate(climate), seen: readSeen(seen), ledger: readLedger(ledger), things: things.map(parseThing) }
  if (![row, climate, seen, ledger].every(({ ok }) => ok) || !parsed.things.every((thing) => thing !== null)) return null
  return { ...parsed, things: parsed.things, ground: { cells, deltas }, mud, birdsUp: birds < 0 ? null : birds, rain, spot, byItself }
}
