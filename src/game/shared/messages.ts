import { isPlayerName } from '../../config/playerName'
import { RANGES, SEASONS, WEATHERS, type Season, type Weather } from '../../config/settings'
import { clamp, type Quat, type Vec3 } from '../../core/math'
import { packCells, packFloats, unpackCells, unpackFloats } from '../../net/pack'
import { BACKPACK } from '../../player/backpack'
import type { GroundEdits } from '../../world/ground'
import { WORLD } from '../../world/stream'
import type { WalkerPose } from '../companions'
import type { Deed, Told } from '../simulation'
import { OP_TYPES, type ThingOp } from './ledger'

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

/** The part of the settings that all players in a room share: it changes the stream itself. */
export interface Climate { readonly season: Season; readonly weather: Weather; readonly intensity: number; readonly wind: number; readonly flow: number }

/**
 * What players tell each other. `count` numbers what one player sent of the kind that adds up (soil, broken ice):
 * somebody who arrives later must not apply those twice.
 */
export type Message =
  | { readonly type: 'pose'; readonly pose: WalkerPose }
  | { readonly type: 'things'; readonly things: readonly ThingState[] }
  | { readonly type: 'ground'; readonly count: number; readonly edits: GroundEdits }
  | { readonly type: 'deed'; readonly count: number; readonly deed: Deed }
  | { readonly type: 'told'; readonly event: Told }
  | { readonly type: 'op'; readonly op: ThingOp }
  | { readonly type: 'climate'; readonly climate: Climate }
  /** Somebody who came later asks one player how the forest is now. */
  | { readonly type: 'ask'; readonly of: number }
  /** The answer, in pieces that fit into a frame. */
  | { readonly type: 'state'; readonly part: number; readonly of: number; readonly text: string }
  /** What a player calls themselves: told to whoever comes, and again when it changes. */
  | { readonly type: 'name'; readonly name: string }

/** Most things in one message, cells in one edit of the ground, and pieces of an answer. A message has to fit into a frame of the relay. */
export const MOST = { things: 300, cells: 2000, parts: 400, id: 1_000_000, count: 1e12, together: 64 } as const
/** Letters of messages that travel in one frame: the relay takes 64,000. */
export const FRAME_ROOM = 48_000
const SURFACES = ['wood', 'ground', 'stone'] as const
const STEP_SURFACES = ['leaves', 'water', 'snow', 'wood', 'stone'] as const
const PACES = ['quiet', 'walk', 'run'] as const
const SIDES = ['left', 'right'] as const
const ACTIONS = ['dig', 'heap'] as const
/** Nothing in the forest is faster than this, m/s or radians per second. */
const FASTEST = 300
/** No thing that splashes is smaller than this, metres. */
const SMALLEST = 0.01
/** And none goes into the water faster than this, m/s: the water it throws up flies as far as the thing was fast. */
const PLUNGE = 40
/** What a walker can be: how far up and down they look, radians, how high their eyes are and how long their steps, metres. */
const LOOK = 1.6
const EYES = [0.3, 2.2] as const
const STRIDE = [0.1, 3] as const
/** Steps are counted up to here and then from the start again. */
const STRIDES = 1_000_000

const mm = (value: number): number => Math.round(value * 1000) / 1000
const fine = (value: number): number => Math.round(value * 1e5) / 1e5
const point = ({ x, y, z }: Vec3): readonly number[] => [mm(x), mm(y), mm(z)]
/** Deepest and highest that anything is told to be, metres: what falls out of the world falls no further for the others. */
const DEEPEST = 400
/** A place, kept inside what the others take for one. */
const spot = ({ x, y, z }: Vec3): readonly number[] => [mm(clamp(x, WORLD.farMinX, WORLD.farMaxX)), mm(clamp(y, -DEEPEST, DEEPEST)), mm(clamp(z, -WORLD.farHalfZ, WORLD.farHalfZ))]
const speed = ({ x, y, z }: Vec3, most = FASTEST): readonly number[] => [mm(clamp(x, -most, most)), mm(clamp(y, -most, most)), mm(clamp(z, -most, most))]
const turn = ({ x, y, z, w }: Quat): readonly number[] => [fine(x), fine(y), fine(z), fine(w)]
const bit = (on: boolean): number => (on ? 1 : 0)

export const encodeThing = ({ id, position, rotation, velocity, spin, resting, fixed }: ThingState): readonly number[] =>
  [id, bit(resting) + 2 * bit(fixed), ...spot(position), ...turn(rotation), ...speed(velocity), ...speed(spin)]

const encodePose = ({ feet, yaw, pitch, eyes, motion, grounded, stride, pace, held, drag, kick, shaking, thrown, soil }: WalkerPose): readonly unknown[] => [
  ...spot(feet), fine(Math.atan2(Math.sin(yaw), Math.cos(yaw))), fine(clamp(pitch, -LOOK, LOOK)), mm(clamp(eyes, EYES[0], EYES[1])), ...speed(motion), bit(grounded),
  stride.count % STRIDES, mm(clamp(stride.progress, 0, 1)), mm(clamp(stride.length, STRIDE[0], STRIDE[1])), PACES.indexOf(pace), bit(thrown), fine(clamp(soil, 0, BACKPACK.maxSoil)),
  held ? [held.id, ...spot(held.position), ...turn(held.rotation)] : 0, drag ? [drag.id, ...point(drag.anchor)] : 0,
  kick ? [mm(clamp(kick.stretch, 0, 1)), ...spot(kick.at), bit(kick.sweeps)] : 0, shaking ? [...spot(shaking.point), fine(clamp(shaking.push, -1, 1))] : 0,
]

const encodeDeed = (deed: Deed): readonly unknown[] => {
  if (deed.type === 'ice') return ['ice', mm(deed.x), mm(deed.z), mm(deed.radius), mm(deed.force)]
  if (deed.type === 'shake') return ['shake', deed.treeId, mm(deed.strength), mm(deed.x), mm(deed.z)]
  const { footfall: { x, z, yaw, side }, print: { snow, earth, leaves } } = deed
  return ['mark', mm(x), mm(z), fine(yaw), SIDES.indexOf(side), mm(snow), mm(earth), mm(leaves)]
}

const encodeTold = (event: Told): readonly unknown[] => {
  const at = spot(event.position)
  if (event.type === 'impact') return ['impact', SURFACES.indexOf(event.surface), ...at, mm(event.strength)]
  if (event.type === 'splash') return ['splash', event.itemId ?? -1, ...at, mm(event.strength), mm(event.size), ...speed(event.velocity, PLUNGE)]
  if (event.type === 'soil') return ['soil', ACTIONS.indexOf(event.action), ...at, fine(event.volume)]
  if (event.type === 'leaves') return ['leaves', ...at]
  return ['step', STEP_SURFACES.indexOf(event.surface), PACES.indexOf(event.pace), ...at]
}

export const encode = (message: Message): string => {
  switch (message.type) {
    case 'pose': return JSON.stringify(['p', ...encodePose(message.pose)])
    case 'things': return JSON.stringify(['i', ...message.things.map(encodeThing)])
    case 'ground': return JSON.stringify(['g', message.count, packCells(message.edits.cells), packFloats(message.edits.deltas)])
    case 'deed': return JSON.stringify(['d', message.count, ...encodeDeed(message.deed)])
    case 'told': return JSON.stringify(['e', ...encodeTold(message.event)])
    case 'op': return JSON.stringify(['o', message.op.type, message.op.id, message.op.type === 'unstow' ? bit(message.op.toHand) : 0])
    case 'climate': return JSON.stringify(['w', ...encodeClimate(message.climate)])
    case 'ask': return JSON.stringify(['a', message.of])
    case 'state': return JSON.stringify(['s', message.part, message.of, message.text])
    case 'name': return JSON.stringify(['n', message.name])
  }
}

/** Reads a row of values one after the other and remembers whether all of them were what they should be. */
export class Row {
  ok = true
  private at = 0
  constructor(private readonly values: readonly unknown[]) {}

  get left(): number { return this.values.length - this.at }
  next(): unknown { return this.values[this.at++] }

  number(lowest: number, highest: number): number {
    const value = this.next()
    if (typeof value === 'number' && Number.isFinite(value) && value >= lowest && value <= highest) return value
    this.ok = false
    return lowest
  }

  whole(lowest: number, highest: number): number {
    const value = this.number(lowest, highest)
    if (!Number.isInteger(value)) this.ok = false
    return value
  }

  flag(): boolean { return this.whole(0, 1) === 1 }
  oneOf<T>(options: readonly T[]): T { return options[this.whole(0, options.length - 1)]! }
  named<T extends string>(options: readonly T[]): T {
    const value = this.next()
    if (options.includes(value as T)) return value as T
    this.ok = false
    return options[0]!
  }

  text(longest: number): string {
    const value = this.next()
    if (typeof value === 'string' && value.length <= longest) return value
    this.ok = false
    return ''
  }

  /** What a player calls themselves, exactly as it is shown: it ends up on the screens of the others. */
  name(): string {
    const value = this.next()
    if (isPlayerName(value)) return value
    this.ok = false
    return ''
  }

  /** A place in or around the forest. */
  place(): Vec3 { return { x: this.number(WORLD.farMinX, WORLD.farMaxX), y: this.number(-500, 500), z: this.number(-WORLD.farHalfZ, WORLD.farHalfZ) } }
  /** Any three numbers of a sensible size: a speed, or a point in the space of a thing. */
  three(most: number): Vec3 { return { x: this.number(-most, most), y: this.number(-most, most), z: this.number(-most, most) } }

  turn(): Quat {
    const [x, y, z, w] = [this.number(-1.01, 1.01), this.number(-1.01, 1.01), this.number(-1.01, 1.01), this.number(-1.01, 1.01)]
    const length = Math.hypot(x, y, z, w)
    if (length < 0.5) this.ok = false
    return this.ok ? { x: x / length, y: y / length, z: z / length, w: w / length } : { x: 0, y: 0, z: 0, w: 1 }
  }

  /** A row inside the row, or null where a 0 says that there is none. */
  inner(): Row | null {
    const value = this.next()
    if (Array.isArray(value)) return new Row(value)
    if (value !== 0) this.ok = false
    return null
  }
}

const parsePose = (row: Row): WalkerPose => {
  const pose = {
    feet: row.place(), yaw: row.number(-4, 4), pitch: row.number(-LOOK, LOOK), eyes: row.number(...EYES), motion: row.three(FASTEST), grounded: row.flag(),
    stride: { count: row.whole(0, STRIDES), progress: row.number(0, 1), length: row.number(...STRIDE) }, pace: row.oneOf(PACES), thrown: row.flag(), soil: row.number(0, BACKPACK.maxSoil),
  }
  const [held, drag, kick, shaking] = [row.inner(), row.inner(), row.inner(), row.inner()]
  const parts = {
    held: held && { id: held.whole(0, MOST.id), position: held.place(), rotation: held.turn() },
    drag: drag && { id: drag.whole(0, MOST.id), anchor: drag.three(20) },
    kick: kick && { stretch: kick.number(0, 1), at: kick.place(), sweeps: kick.flag() },
    shaking: shaking && { point: shaking.place(), push: shaking.number(-1, 1) },
  }
  if ([held, drag, kick, shaking].some((inner) => inner && !inner.ok)) row.ok = false
  return { ...pose, ...parts }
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
  if (type === 'ice') return { type, x: row.number(WORLD.minX, WORLD.maxX), z: row.number(-WORLD.halfZ, WORLD.halfZ), radius: row.number(0, 3), force: row.number(0, 50) }
  if (type === 'shake') return { type, treeId: row.whole(0, MOST.id), strength: row.number(0, 1), x: row.number(-1, 1), z: row.number(-1, 1) }
  const footfall = { x: row.number(WORLD.farMinX, WORLD.farMaxX), z: row.number(-WORLD.farHalfZ, WORLD.farHalfZ), yaw: row.number(-1e4, 1e4), side: row.oneOf(SIDES) }
  return { type, footfall, print: { snow: row.number(0, 1), earth: row.number(0, 1), leaves: row.number(0, 1) } }
}

const parseTold = (row: Row): Told => {
  const type = row.named(['impact', 'splash', 'soil', 'step', 'leaves'] as const)
  if (type === 'impact') return { type, surface: row.oneOf(SURFACES), position: row.place(), strength: row.number(0, 100) }
  if (type === 'splash') {
    const itemId = row.whole(-1, MOST.id)
    // A thing of no size has no splash: the depth of the water is measured in sizes of the thing.
    return { type, itemId: itemId < 0 ? null : itemId, position: row.place(), strength: row.number(0, 1), size: row.number(SMALLEST, 1), velocity: row.three(PLUNGE) }
  }
  if (type === 'soil') return { type, action: row.oneOf(ACTIONS), position: row.place(), volume: row.number(0, 1) }
  if (type === 'leaves') return { type, position: row.place() }
  return { type, surface: row.oneOf(STEP_SURFACES), pace: row.oneOf(PACES), position: row.place() }
}

const parseEdits = (row: Row): GroundEdits => {
  const [cells, deltas] = [unpackCells(row.next()), unpackFloats(row.next())]
  if (!cells || !deltas || cells.length !== deltas.length || cells.length > MOST.cells) row.ok = false
  return { cells: cells ?? new Uint32Array(), deltas: deltas ?? new Float32Array() }
}

export const encodeClimate = ({ season, weather, intensity, wind, flow }: Climate): readonly unknown[] => [season, weather, intensity, wind, flow]
export const parseClimate = (row: Row): Climate =>
  ({ season: row.named(SEASONS), weather: row.named(WEATHERS), intensity: row.number(...RANGES.intensity), wind: row.number(...RANGES.wind), flow: row.number(...RANGES.flow) })

const parseOp = (row: Row): ThingOp => {
  const [type, id, toHand] = [row.named(OP_TYPES), row.whole(0, MOST.id), row.flag()]
  return type === 'unstow' ? { type, id, toHand } : { type, id }
}

const parseRow = (kind: unknown, row: Row, values: readonly unknown[]): Message | null => {
  switch (kind) {
    case 'p': return { type: 'pose', pose: parsePose(row) }
    case 'i': {
      const things = values.slice(1).map(parseThing)
      return things.length <= MOST.things && things.every((thing) => thing !== null) ? { type: 'things', things } : null
    }
    case 'g': return { type: 'ground', count: row.whole(0, MOST.count), edits: parseEdits(row) }
    case 'd': return { type: 'deed', count: row.whole(0, MOST.count), deed: parseDeed(row) }
    case 'e': return { type: 'told', event: parseTold(row) }
    case 'o': return { type: 'op', op: parseOp(row) }
    case 'w': return { type: 'climate', climate: parseClimate(row) }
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
