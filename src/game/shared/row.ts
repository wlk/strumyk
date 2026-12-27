import { isPlayerName } from '../../config/playerName'
import { clamp, type Quat, type Vec3 } from '../../core/math'
import { WORLD } from '../../world/stream'

/** Highest number that a thing can have. */
export const MOST_ID = 1_000_000
/** Nothing in the forest is faster than this, m/s or radians per second. */
export const FASTEST = 300
/** Deepest and highest that anything is told to be, metres: what falls out of the world falls no further for the others. */
const DEEPEST = 400

/** Numbers as short as they can be told: to a millimetre, or finer. */
export const mm = (value: number): number => Math.round(value * 1000) / 1000
export const fine = (value: number): number => Math.round(value * 1e5) / 1e5
export const bit = (on: boolean): number => (on ? 1 : 0)
/** A direction in the level, also after many turns. */
export const angle = (yaw: number): number => fine(Math.atan2(Math.sin(yaw), Math.cos(yaw)))
/** A place, kept inside what the others take for one. */
export const spot = ({ x, y, z }: Vec3): readonly number[] =>
  [mm(clamp(x, WORLD.farMinX, WORLD.farMaxX)), mm(clamp(y, -DEEPEST, DEEPEST)), mm(clamp(z, -WORLD.farHalfZ, WORLD.farHalfZ))]
/** Any three numbers that are no bigger than `most`. */
export const three = ({ x, y, z }: Vec3, most = FASTEST): readonly number[] => [mm(clamp(x, -most, most)), mm(clamp(y, -most, most)), mm(clamp(z, -most, most))]
export const turn = ({ x, y, z, w }: Quat): readonly number[] => [fine(x), fine(y), fine(z), fine(w)]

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
  /** The number of a loose thing. */
  thing(): number { return this.whole(0, MOST_ID) }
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

  /** Which way something points: no longer than one metre, and not nowhere. */
  direction(): Vec3 {
    const way = this.three(1)
    if (Math.hypot(way.x, way.y, way.z) < 0.5) this.ok = false
    return way
  }

  /** A row inside the row, or null where a 0 says that there is none. */
  inner(): Row | null {
    const value = this.next()
    if (Array.isArray(value)) return new Row(value)
    if (value !== 0) this.ok = false
    return null
  }

  /** What is read from a row inside the row, or null where a 0 says that there is none. */
  maybe<T>(read: (row: Row) => T): T | null {
    const inner = this.inner()
    return inner && this.take(inner, read)
  }

  /** The same for a row of rows, no more than `most`. */
  list<T>(most: number, read: (row: Row) => T): readonly T[] {
    const inner = this.inner()
    if (!inner) return []
    if (inner.left > most) this.ok = false
    return Array.from({ length: Math.min(most, inner.left) }, () => inner.inner() ?? new Row([])).map((row) => this.take(row, read))
  }

  private take<T>(inner: Row, read: (row: Row) => T): T {
    const value = read(inner)
    if (!inner.ok) this.ok = false
    return value
  }
}
