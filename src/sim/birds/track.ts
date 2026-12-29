import { lerp, type Vec3 } from '../../core/math'

/** Where somebody is on a track. Written in place: it is asked for every bird in every picture. */
export interface TrackPoint {
  x: number
  y: number
  z: number
  /** Length 1, along the way. */
  dx: number
  dy: number
  dz: number
  /** How much the way turns to the left there, radians per metre. */
  bend: number
}
export const trackPoint = (): TrackPoint => ({ x: 0, y: 0, z: 0, dx: 0, dy: 0, dz: -1, bend: 0 })

/** Metres between two stored places. */
const GRAIN = 2
/** The way between two corners is measured in so many parts. */
const PARTS = 16
/** Of a cubic B-spline: values, first and second derivatives. They belong to this file and are written in place. */
const value = new Float64Array(4)
const slope = new Float64Array(4)
const curve = new Float64Array(4)

const weigh = (t: number): void => {
  const u = 1 - t
  value[0] = (u * u * u) / 6
  value[1] = (3 * t * t * t - 6 * t * t + 4) / 6
  value[2] = (1 + 3 * t + 3 * t * t - 3 * t * t * t) / 6
  value[3] = (t * t * t) / 6
  slope[0] = (-u * u) / 2
  slope[1] = (3 * t * t - 4 * t) / 2
  slope[2] = (1 + 2 * t - 3 * t * t) / 2
  slope[3] = (t * t) / 2
  curve[0] = u
  curve[1] = 3 * t - 2
  curve[2] = 1 - 3 * t
  curve[3] = t
}

/** The place `at` between the entries of a row, which goes round or straight on beyond its ends. */
const entry = (row: ArrayLike<number>, n: number, isRound: boolean): number => {
  const last = row.length - 1
  if (isRound) return row[((n % row.length) + row.length) % row.length]!
  if (n < 0) return row[0]! + (row[0]! - row[1]!) * -n
  return n > last ? row[last]! + (row[last]! - row[last - 1]!) * (n - last) : row[n]!
}
const mixed = (row: ArrayLike<number>, n: number, isRound: boolean, by: Float64Array): number => {
  let sum = 0
  for (let k = 0; k < 4; k++) sum += entry(row, n - 1 + k, isRound) * by[k]!
  return sum
}

interface Rows { readonly x: ArrayLike<number>; readonly y: ArrayLike<number>; readonly z: ArrayLike<number> }

/** The way between the corners, cut into pieces that are all equally long. */
const evenly = (corners: readonly Vec3[], isRound: boolean): Rows & { readonly length: number; readonly grain: number } => {
  const rows: Rows = { x: corners.map(({ x }) => x), y: corners.map(({ y }) => y), z: corners.map(({ z }) => z) }
  const pieces = (isRound ? corners.length : corners.length - 1) * PARTS
  const fine = Array.from({ length: pieces + 1 }, (_, n): Vec3 => {
    const at = Math.min(Math.floor(n / PARTS), pieces / PARTS - 1)
    weigh(n / PARTS - at)
    return { x: mixed(rows.x, at, isRound, value), y: mixed(rows.y, at, isRound, value), z: mixed(rows.z, at, isRound, value) }
  })
  let length = 0
  const passed = fine.map((place, n) => {
    const before = fine[Math.max(0, n - 1)]!
    length += Math.hypot(place.x - before.x, place.y - before.y, place.z - before.z)
    return length
  })
  const count = Math.max(4, Math.round(length / GRAIN))
  const grain = length / count
  let n = 0
  const places = Array.from({ length: isRound ? count : count + 1 }, (_, k): Vec3 => {
    while (n < fine.length - 2 && passed[n + 1]! < k * grain) n++
    const [a, b] = [fine[n]!, fine[n + 1]!]
    const t = Math.min(1, (k * grain - passed[n]!) / Math.max(1e-9, passed[n + 1]! - passed[n]!))
    return { x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), z: lerp(a.z, b.z, t) }
  })
  return { length, grain, x: Float64Array.from(places, ({ x }) => x), y: Float64Array.from(places, ({ y }) => y), z: Float64Array.from(places, ({ z }) => z) }
}

/** A way through the air, and how far birds get from it to both sides without touching a trunk, metres. */
export interface Way { readonly track: Track; readonly beside: number }

/**
 * A way through the air without corners, whose bend changes softly as well: a bird leans into its turns, and must not jerk. It
 * passes close by the places that it was planned with. A round one ends where it began.
 */
export class Track {
  readonly length: number
  private readonly rows: Rows
  private readonly grain: number

  constructor(corners: readonly Vec3[], readonly isRound = false) {
    if (corners.length < (isRound ? 3 : 2)) throw new Error('A track needs more corners')
    const { length, grain, ...rows } = evenly(corners, isRound)
    this.length = length
    this.grain = grain
    this.rows = rows
  }

  /** So many metres after its beginning. Beyond its ends a way that is not round goes straight on. */
  at(metres: number, out: TrackPoint): TrackPoint {
    const { rows: { x, y, z }, grain, isRound } = this
    const place = metres / grain
    const n = Math.floor(place)
    weigh(place - n)
    out.x = mixed(x, n, isRound, value)
    out.y = mixed(y, n, isRound, value)
    out.z = mixed(z, n, isRound, value)
    const [vx, vy, vz] = [mixed(x, n, isRound, slope), mixed(y, n, isRound, slope), mixed(z, n, isRound, slope)]
    const pace = Math.max(1e-9, Math.hypot(vx, vy, vz))
    out.dx = vx / pace
    out.dy = vy / pace
    out.dz = vz / pace
    const level = Math.max(1e-6, Math.hypot(vx, vz))
    out.bend = (mixed(x, n, isRound, curve) * vz - mixed(z, n, isRound, curve) * vx) / (level * level * level)
    return out
  }
}
