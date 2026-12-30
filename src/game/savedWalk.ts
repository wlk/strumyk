import { clamp, vec3, type Quat, type Vec3 } from '../core/math'
import { parseRuns, type Runs } from '../core/runs'
import { isRecord, type Raw } from '../core/unknown'
import { BACKPACK, type SlotKind } from '../player/backpack'
import { SAVED_WATER } from '../sim/streamWater'
import { DIG, SAVED_SOIL } from '../world/ground'
import type { ItemKind, Layout } from '../world/layout'
import { MOST_LUMPS, type Lump } from '../world/daub'
import { SIGHTS, type Sight } from '../world/sights'
import { WORLD } from '../world/stream'
import { wornDownAt } from '../world/terrain'
import { countOfThings, thingOf } from '../world/thingNumbers'
import { isBesideUprooted } from '../world/uprooted'
import { lumpRow, parseLumps } from './lumpRow'
import type { Logged } from './systems/logbook'

/** A thing that lies somewhere in the forest. */
export interface LyingThing {
  readonly id: number
  readonly position: Vec3
  readonly rotation: Quat
  /** It was still rolling, falling or drifting. */
  readonly awake: boolean
  /** Somebody stood it up, or mud holds it. */
  readonly fast: boolean
}

/** What the player carries, by the numbers of the things. */
export interface Carried {
  readonly pack: { readonly slots: readonly (readonly number[] | null)[]; readonly soil: number }
  /** The slot is the one that the thing in the hand came from. */
  readonly hand: { readonly id: number; readonly slot: number | null } | null
}

/** Everything in the backpack and in the hand. */
export const carriedIds = ({ pack, hand }: Carried): readonly number[] => [...pack.slots.flatMap((slot) => slot ?? []), ...(hand ? [hand.id] : [])]

/**
 * Everything the player changed. The rest of the forest grows the same on every load. Snow, tracks, broken ice and wet
 * trees are left out: they come and go by themselves.
 */
export interface SavedWalk extends Carried {
  /** The clock of this forest. */
  readonly seconds: number
  /** How long the player walked in it, and how far. */
  readonly logged: Logged
  readonly player: { readonly x: number; readonly y: number; readonly z: number; readonly yaw: number; readonly pitch: number; readonly crouching: boolean }
  /** What was dug out and heaped up, as in `Ground.changes`. */
  readonly soil: Runs
  /** Soil that sticks to wood and stones. */
  readonly mud: readonly Lump[]
  /** Water behind dams, as in `StreamWater.raised`. */
  readonly water: Runs
  /** Rain that stood on the ground, metres. Null in walks that were saved before it did. */
  readonly rain: number | null
  /** Every thing in the places the player has been to, unless it is carried. */
  readonly things: readonly LyingThing[]
  readonly shovelSpot: number
  /** Places on the map. */
  readonly places: readonly string[]
  readonly sights: readonly Sight[]
}

type Row = readonly [id: number, x: number, y: number, z: number, qx: number, qy: number, qz: number, qw: number, how: 0 | 1 | 2]
/** How a thing lies, as it is saved. */
const [LIES, MOVES, STANDS_FAST] = [0, 1, 2] as const

/** Positions are saved to a tenth of a millimetre. */
const PRECISION = 1e4
/**
 * The shape of the ground on which a walk was saved. It goes up when the ground gets lower or higher somewhere, and says nothing
 * about what the player dug: 1 has deep mud on some banks, 2 also hollows where trees were torn out, and walks from before say nothing.
 */
const GROUND_SHAPE = 2
/** Walks from the time between: their ground has the deep mud already. What stands in it must not wake, or it falls. */
const MUD_ONLY = 1
/** Nobody sees a gap below a thing that is smaller than this, metres. */
const GAP = 0.005
/** Water is never higher above the ordinary stream than this, metres, and no rain ever puts more of it on the ground. */
const HIGHEST_WATER = 5
const MOST_RAIN = 1
/** Straight up or down is as far as a head turns, radians. */
const STEEPEST = Math.PI / 2

const rounded = (v: number): number => Math.round(v * PRECISION) / PRECISION

const toRow = ({ id, position: p, rotation: q, awake, fast }: LyingThing): Row =>
  [id, rounded(p.x), rounded(p.y), rounded(p.z), rounded(q.x), rounded(q.y), rounded(q.z), rounded(q.w), fast ? STANDS_FAST : awake ? MOVES : LIES]

/** Short enough for the few megabytes that browsers give to a page. */
export const writeWalk = (walk: SavedWalk): string =>
  JSON.stringify({ ...walk, ground: GROUND_SHAPE, mud: walk.mud.map(lumpRow), rain: walk.rain === null ? null : rounded(walk.rain), things: walk.things.map(toRow) })

const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)
const isIndex = (value: unknown, count: number): value is number => Number.isInteger(value) && (value as number) >= 0 && (value as number) < count

class Unreadable extends Error {}
const must = <T>(value: T | null | undefined | false, what: string): T => {
  if (value === null || value === undefined || value === false) throw new Unreadable(what)
  return value
}
const numberOf = (value: unknown, what: string): number => {
  must(isNumber(value), what)
  return value as number
}
const listOf = (value: unknown, what: string): readonly unknown[] => must(Array.isArray(value) && (value as readonly unknown[]), what)

/** `wakes` says where the ground was higher when the walk was saved. What slept there would hang in the air, so it wakes up and falls. */
const parseThing = (raw: unknown, count: number, wakes: (x: number, z: number) => boolean): LyingThing => {
  const row = listOf(raw, 'thing')
  must(row.length === 9 && row.every(isNumber), 'thing')
  const [id, x, y, z, qx, qy, qz, qw, how] = row as readonly number[]
  const size = Math.hypot(qx!, qy!, qz!, qw!)
  must(isIndex(id, count) && x! >= WORLD.minX && x! <= WORLD.maxX && size > 0.5, 'thing')
  const awake = how === MOVES || wakes(x!, z!)
  return { id: id!, position: vec3(x!, y!, z!), rotation: { x: qx! / size, y: qy! / size, z: qz! / size, w: qw! / size }, awake, fast: how === STANDS_FAST && !awake }
}

/** Walks from before anybody counted know at least how long their forest has been there. */
const parseLogged = ({ logged, seconds }: Raw): Logged => {
  if (logged === undefined) return { seconds: Math.max(0, numberOf(seconds, 'seconds')), metres: 0 }
  const { seconds: played, metres } = must(isRecord(logged) && logged, 'logbook')
  return { seconds: Math.max(0, numberOf(played, 'logbook')), metres: Math.max(0, numberOf(metres, 'logbook')) }
}

const parsePlayer = (raw: unknown): SavedWalk['player'] => {
  const { x, y, z, yaw, pitch, crouching } = must(isRecord(raw) && raw, 'player')
  return {
    x: clamp(numberOf(x, 'x'), WORLD.playMinX, WORLD.playMaxX), y: numberOf(y, 'y'), z: numberOf(z, 'z'), yaw: numberOf(yaw, 'yaw'),
    pitch: clamp(numberOf(pitch, 'pitch'), -STEEPEST, STEEPEST), crouching: crouching === true,
  }
}

/** Branches and logs fit into no backpack and no hand. */
const isPortable = (kind: ItemKind | undefined): kind is SlotKind => kind !== undefined && kind !== 'branch' && kind !== 'log'

const parseSlot = (raw: unknown, kindOf: (id: unknown) => ItemKind | undefined): readonly number[] | null => {
  if (raw === null) return null
  const ids = listOf(raw, 'slot')
  const kind = kindOf(ids[0])
  must(isPortable(kind) && ids.length <= BACKPACK.stack[kind] && ids.every((id) => kindOf(id) === kind), 'slot')
  return ids as readonly number[]
}

const parseCarried = ({ pack, hand }: Raw, kindOf: (id: unknown) => ItemKind | undefined): Carried => {
  const { slots, soil } = must(isRecord(pack) && pack, 'backpack')
  const parsed = listOf(slots, 'slots').map((slot) => parseSlot(slot, kindOf))
  must(parsed.length === BACKPACK.slots, 'slots')
  const inPack = { slots: parsed, soil: clamp(numberOf(soil, 'soil'), 0, BACKPACK.maxSoil) }
  if (hand === null) return { pack: inPack, hand }
  const { id, slot } = must(isRecord(hand) && hand, 'hand')
  must(isPortable(kindOf(id)) && (slot === null || isIndex(slot, BACKPACK.slots)), 'hand')
  return { pack: inPack, hand: { id: id as number, slot: slot as number | null } }
}

const parse = (raw: unknown, layout: Layout): SavedWalk => {
  const saved = must(isRecord(raw) && raw, 'walk')
  const count = countOfThings(layout)
  const kindOf = (id: unknown): ItemKind | undefined => (isIndex(id, count) ? thingOf(layout, id)?.kind : undefined)
  const carried = parseCarried(saved, kindOf)
  const wasHigher = (x: number, z: number): boolean =>
    saved.ground !== GROUND_SHAPE && (isBesideUprooted(x, z) || (saved.ground !== MUD_ONLY && wornDownAt(x, z) > GAP))
  const things = listOf(saved.things, 'things').map((row) => parseThing(row, count, wasHigher))
  const ids = [...things.map(({ id }) => id), ...carriedIds(carried)]
  must(new Set(ids).size === ids.length, 'a thing is in two places')
  must(isIndex(saved.shovelSpot, layout.shovelSpots.length), 'shovel')
  const cells = Math.round((WORLD.maxX - WORLD.minX) / WORLD.cell)
  return {
    ...carried, things,
    seconds: Math.max(0, numberOf(saved.seconds, 'seconds')), logged: parseLogged(saved), player: parsePlayer(saved.player), shovelSpot: saved.shovelSpot as number,
    soil: must(parseRuns(saved.soil, {
      count: cells * Math.round((WORLD.halfZ * 2) / WORLD.cell), least: Math.floor(-DIG.maxDepth / SAVED_SOIL), most: Math.ceil(DIG.maxHeight / SAVED_SOIL),
    }), 'soil'),
    // Walks from before mud stuck to anything say nothing about it.
    mud: must(parseLumps(saved.mud ?? [], MOST_LUMPS), 'mud'),
    water: must(parseRuns(saved.water, { count: cells, least: 0, most: HIGHEST_WATER / SAVED_WATER }), 'water'),
    rain: saved.rain === undefined || saved.rain === null ? null : clamp(numberOf(saved.rain, 'rain'), 0, MOST_RAIN),
    places: listOf(saved.places, 'places').filter((id) => typeof id === 'string'),
    sights: SIGHTS.filter((sight) => listOf(saved.sights, 'sights').includes(sight)),
  }
}

/** Data from the browser can be of any age and shape. Returns null, with a warning in the console, if it is no walk through this forest. */
export const readWalk = (text: string | null, layout: Layout): SavedWalk | null => {
  try {
    return parse(JSON.parse(text ?? 'null'), layout)
  } catch (error) {
    console.warn('The saved walk could not be read.', error)
    return null
  }
}

/**
 * Changes whenever something in the forest lies, stands or is numbered differently. A walk from another forest cannot go on: its
 * things would have other numbers, and trees could stand where the player does. The feeder came later and is left out: nothing was
 * moved for it, so walks from before go on in the same forest.
 */
export const forestMark = ({ items, trees, boulders, wood, shovelSpots, ruins, feeder }: Layout): string => {
  let hash = 0x811c9dc5
  // Centimetres: the last digits of a sine differ from browser to browser.
  const mix = (...values: readonly number[]): void => { for (const v of values) hash = Math.imul(hash ^ Math.round(v * 100), 0x01000193) }
  for (const { kind, variant, scale, x, z } of items) mix(kind.charCodeAt(0), variant, scale, x, z)
  for (const { species, x, y, z, scale } of trees) mix(species, x, y, z, scale)
  for (const { variant, x, y, z, scale } of boulders) mix(variant, x, y, z, scale)
  const later = new Set(feeder.wood)
  for (const piece of wood) if (!later.has(piece)) mix(piece.nodes.length, piece.nodes[0]!.x, piece.nodes[0]!.y, piece.nodes[0]!.z)
  for (const { x, z } of shovelSpots) mix(x, z)
  for (const { center: { x, y, z } } of ruins.solids) mix(x, y, z)
  return (hash >>> 0).toString(36)
}
