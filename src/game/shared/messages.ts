import { RANGES, SEASONS, WEATHERS, type Climate } from '../../config/settings'
import type { Quat, Vec3 } from '../../core/math'
import { packCells, packFloats, unpackCells, unpackFloats } from '../../net/pack'
import type { Lump } from '../../world/daub'
import type { GroundEdits } from '../../world/ground'
import { WORLD } from '../../world/stream'
import type { SoilAction } from '../gear'
import { lumpRow, parseLumps } from '../lumpRow'
import type { Deed, StepSurface, Told } from '../simulation'
import type { WalkerPose } from '../walkerPose'
import { OP_TYPES, type ThingOp } from './ledger'
import { encodePose, PACES, parsePose, SIDES } from './poseMessage'
import { bit, FASTEST, fine, mm, MOST_ID, Row, spot, three, turn } from './row'

/** Where a thing is and how it moves, as the player who looks after it tells the others. */
export interface ThingState {
  readonly id: number
  readonly position: Vec3
  readonly rotation: Quat
  readonly velocity: Vec3
  readonly spin: Vec3
  /** It lies still: this is where it stays. */
  readonly resting: boolean
  /** Stuck in the ground, like the shovel before anybody finds it. */
  readonly fixed: boolean
}

/** Season and weather of a room, and whose choice the weather is. */
export interface RoomClimate {
  readonly climate: Climate
  /** Nobody has chosen this weather: it came by itself. */
  readonly byItself: boolean
}

/**
 * What players tell each other. `count` numbers what one player sent of the kind that adds up (soil, broken ice):
 * somebody who arrives later must not apply those twice.
 */
export type Message =
  /** `ago`: 0 for now, 1 for how it was one step before something changed all of a sudden. */
  | { readonly type: 'pose'; readonly pose: WalkerPose; readonly ago: number }
  | { readonly type: 'things'; readonly things: readonly ThingState[] }
  | { readonly type: 'ground'; readonly count: number; readonly edits: GroundEdits }
  /** Soil that somebody put on wood or stones, or that came off them: how much more there is of each lump. */
  | { readonly type: 'mud'; readonly count: number; readonly lumps: readonly Lump[] }
  | { readonly type: 'deed'; readonly count: number; readonly deed: Deed }
  | { readonly type: 'told'; readonly event: Told }
  | { readonly type: 'op'; readonly op: ThingOp }
  /**
   * `begins`: the weather is news. It has just come up by itself, slowly, or somebody wants it at once. Otherwise only the season, the wind or
   * the stream was changed, and the weather goes on as it was.
   */
  | (RoomClimate & { readonly type: 'climate'; readonly begins: boolean })
  /** Somebody who came later asks one player how the forest is now. */
  | { readonly type: 'ask'; readonly of: number }
  /** The answer, in pieces that fit into a frame. */
  | { readonly type: 'state'; readonly part: number; readonly of: number; readonly text: string }
  /** What a player calls themselves: told to whoever comes, and again when it changes. */
  | { readonly type: 'name'; readonly name: string }

/** Most things in one message, cells in one edit of the ground, and pieces of an answer. A message has to fit into a frame of the relay. */
export const MOST = { things: 300, cells: 2000, lumps: 400, parts: 400, id: MOST_ID, count: 1e12, together: 64 } as const
/** Letters of messages that travel in one frame: the relay takes 64,000. */
export const FRAME_ROOM = 48_000
const SURFACES = ['wood', 'ground', 'stone'] as const
const STEP_SURFACES = ['leaves', 'water', 'snow', 'wood', 'stone', 'ice', 'mud', 'earth', 'grass', 'moss', 'sand'] as const satisfies readonly StepSurface[]
const ACTIONS = ['dig', 'heap', 'daub', 'scrape', 'crumble'] as const satisfies readonly SoilAction[]
const ICE_LOADS = ['blow', 'weight'] as const
/** Nothing that a boot stands on is higher or lower than this, metres. */
const HIGHEST = 400
/** No thing that splashes is smaller than this, metres. */
const SMALLEST = 0.01
/** And none goes into the water faster than this, m/s: the water it throws up flies as far as the thing was fast. */
const PLUNGE = 40

export const encodeThing = ({ id, position, rotation, velocity, spin, resting, fixed }: ThingState): readonly number[] =>
  [id, bit(resting) + 2 * bit(fixed), ...spot(position), ...turn(rotation), ...three(velocity), ...three(spin)]

const encodeDeed = (deed: Deed): readonly unknown[] => {
  if (deed.type === 'ice') return ['ice', mm(deed.x), mm(deed.z), mm(deed.radius), mm(deed.force), ICE_LOADS.indexOf(deed.load)]
  if (deed.type === 'shake') return ['shake', deed.treeId, mm(deed.strength), mm(deed.x), mm(deed.z)]
  const { footfall: { x, z, yaw, side, on }, print: { snow, earth, leaves, mud } } = deed
  return ['mark', mm(x), mm(z), fine(yaw), SIDES.indexOf(side), on === null ? 0 : [mm(on)], mm(snow), mm(earth), mm(leaves), mm(mud)]
}

const encodeTold = (event: Told): readonly unknown[] => {
  const at = spot(event.position)
  if (event.type === 'impact') return ['impact', SURFACES.indexOf(event.surface), ...at, mm(event.strength)]
  if (event.type === 'splash') return ['splash', event.itemId ?? -1, ...at, mm(event.strength), mm(event.size), ...three(event.velocity, PLUNGE)]
  if (event.type === 'soil') return ['soil', ACTIONS.indexOf(event.action), ...at, fine(event.volume)]
  if (event.type === 'leaves') return ['leaves', ...at]
  if (event.type === 'scrape') return ['scrape', ...at, mm(event.strength)]
  return ['step', STEP_SURFACES.indexOf(event.surface), PACES.indexOf(event.pace), ...at]
}

export const encode = (message: Message): string => {
  switch (message.type) {
    case 'pose': return JSON.stringify(['p', ...encodePose(message.pose), message.ago])
    case 'things': return JSON.stringify(['i', ...message.things.map(encodeThing)])
    case 'ground': return JSON.stringify(['g', message.count, packCells(message.edits.cells), packFloats(message.edits.deltas)])
    case 'mud': return JSON.stringify(['m', message.count, message.lumps.map(lumpRow)])
    case 'deed': return JSON.stringify(['d', message.count, ...encodeDeed(message.deed)])
    case 'told': return JSON.stringify(['e', ...encodeTold(message.event)])
    case 'op': return JSON.stringify(['o', message.op.type, message.op.id, message.op.type === 'unstow' ? bit(message.op.toHand) : 0])
    case 'climate': return JSON.stringify(['w', ...encodeClimate(message.climate), bit(message.byItself), bit(message.begins)])
    case 'ask': return JSON.stringify(['a', message.of])
    case 'state': return JSON.stringify(['s', message.part, message.of, message.text])
    case 'name': return JSON.stringify(['n', message.name])
  }
}

export const parseThing = (values: unknown): ThingState | null => {
  if (!Array.isArray(values)) return null
  const row = new Row(values)
  const [id, flags] = [row.whole(0, MOST.id), row.whole(0, 3)]
  const thing = { id, position: row.place(), rotation: row.turn(), velocity: row.three(FASTEST), spin: row.three(FASTEST), resting: (flags & 1) === 1, fixed: (flags & 2) === 2 }
  return row.ok ? thing : null
}

const parseDeed = (row: Row): Deed => {
  const type = row.named(['ice', 'shake', 'mark'] as const)
  if (type === 'ice') return { type, x: row.number(WORLD.minX, WORLD.maxX), z: row.number(-WORLD.halfZ, WORLD.halfZ), radius: row.number(0, 3), force: row.number(0, 50), load: row.oneOf(ICE_LOADS) }
  if (type === 'shake') return { type, treeId: row.whole(0, MOST.id), strength: row.number(0, 1), x: row.number(-1, 1), z: row.number(-1, 1) }
  const footfall = {
    x: row.number(WORLD.farMinX, WORLD.farMaxX), z: row.number(-WORLD.farHalfZ, WORLD.farHalfZ), yaw: row.number(-1e4, 1e4), side: row.oneOf(SIDES),
    on: row.maybe((inner) => inner.number(-HIGHEST, HIGHEST)),
  }
  return { type, footfall, print: { snow: row.number(0, 1), earth: row.number(0, 1), leaves: row.number(0, 1), mud: row.number(0, 1) } }
}

const parseTold = (row: Row): Told => {
  const type = row.named(['impact', 'splash', 'soil', 'step', 'leaves', 'scrape'] as const)
  if (type === 'impact') return { type, surface: row.oneOf(SURFACES), position: row.place(), strength: row.number(0, 100) }
  if (type === 'splash') {
    const itemId = row.whole(-1, MOST.id)
    // A thing of no size has no splash: the depth of the water is measured in sizes of the thing.
    return { type, itemId: itemId < 0 ? null : itemId, position: row.place(), strength: row.number(0, 1), size: row.number(SMALLEST, 1), velocity: row.three(PLUNGE) }
  }
  if (type === 'soil') return { type, action: row.oneOf(ACTIONS), position: row.place(), volume: row.number(0, 1) }
  if (type === 'leaves') return { type, position: row.place() }
  if (type === 'scrape') return { type, position: row.place(), strength: row.number(0, 1) }
  return { type, surface: row.oneOf(STEP_SURFACES), pace: row.oneOf(PACES), position: row.place() }
}

const parseEdits = (row: Row): GroundEdits => {
  const [cells, deltas] = [unpackCells(row.next()), unpackFloats(row.next())]
  if (!cells || !deltas || cells.length !== deltas.length || cells.length > MOST.cells) row.ok = false
  return { cells: cells ?? new Uint32Array(), deltas: deltas ?? new Float32Array() }
}

export const encodeClimate = ({ season, weather, intensity, wind, flow, weatherChanges }: Climate): readonly unknown[] =>
  [season, weather, intensity, wind, flow, bit(weatherChanges)]
export const parseClimate = (row: Row): Climate => ({
  season: row.named(SEASONS), weather: row.named(WEATHERS), intensity: row.number(...RANGES.intensity), wind: row.number(...RANGES.wind), flow: row.number(...RANGES.flow),
  weatherChanges: row.flag(),
})

const parseOp = (row: Row): ThingOp => {
  const [type, id, toHand] = [row.named(OP_TYPES), row.whole(0, MOST.id), row.flag()]
  return type === 'unstow' ? { type, id, toHand } : { type, id }
}

const parseRow = (kind: unknown, row: Row, values: readonly unknown[]): Message | null => {
  switch (kind) {
    case 'p': return { type: 'pose', pose: parsePose(row), ago: row.whole(0, 1) }
    case 'i': {
      const things = values.slice(1).map(parseThing)
      return things.length <= MOST.things && things.every((thing) => thing !== null) ? { type: 'things', things } : null
    }
    case 'g': return { type: 'ground', count: row.whole(0, MOST.count), edits: parseEdits(row) }
    case 'm': {
      const [count, lumps] = [row.whole(0, MOST.count), parseLumps(row.next(), MOST.lumps)]
      return lumps && { type: 'mud', count, lumps }
    }
    case 'd': return { type: 'deed', count: row.whole(0, MOST.count), deed: parseDeed(row) }
    case 'e': return { type: 'told', event: parseTold(row) }
    case 'o': return { type: 'op', op: parseOp(row) }
    case 'w': return { type: 'climate', climate: parseClimate(row), byItself: row.flag(), begins: row.flag() }
    case 'a': return { type: 'ask', of: row.whole(0, 9) }
    case 's': return { type: 'state', part: row.whole(0, MOST.parts), of: row.whole(1, MOST.parts), text: row.text(60_000) }
    case 'n': return { type: 'name', name: row.name() }
    default: return null
  }
}

const read = (values: unknown): Message | null => {
  if (!Array.isArray(values)) return null
  const row = new Row(values)
  const message = parseRow(row.next(), row, values)
  return message && row.ok ? message : null
}

const fromJson = (text: string): unknown => {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

/** What another player said, or null for anything that is not exactly what it should be. Other players are not trusted. */
export const parse = (text: string): Message | null => read(fromJson(text))

/**
 * Several messages in frames as full as they may be: the relay counts frames, and so does whoever pays for it.
 * `bodies` are encoded messages.
 */
export const together = (bodies: readonly string[]): readonly string[] => {
  const frames: string[][] = []
  let room = 0
  for (const body of bodies) {
    if (frames.length === 0 || room < body.length || frames.at(-1)!.length >= MOST.together) {
      frames.push([])
      room = FRAME_ROOM
    }
    frames.at(-1)!.push(body)
    room -= body.length + 1
  }
  return frames.map((frame) => `[${frame.join(',')}]`)
}

/** The messages of one frame, in their order: one, or several that were sent together. Null if any of them is wrong. */
export const parseAll = (text: string): readonly Message[] | null => {
  const values = fromJson(text)
  if (!Array.isArray(values) || !Array.isArray(values[0])) {
    const single = read(values)
    return single && [single]
  }
  if (values.length > MOST.together) return null
  const messages = values.map(read)
  return messages.every((message) => message !== null) ? messages : null
}
