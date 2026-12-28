import { vec3 } from '../core/math'
import { LUMP, type Lump } from '../world/daub'
import { WORLD } from '../world/stream'

/** Rows of whole numbers, for the storage of the browser and for other players: millimetres, thousandths and cubic centimetres. */
const [PLACE, FACING, VOLUME] = [1e3, 1e3, 1e6] as const
/** No mud is lower or higher than this, metres. */
const HIGHEST = 400
/** A row may tell of more or less mud than one lump has: changes add up. Cubic metres. */
const MOST = 4 * LUMP.most

export const lumpRow = ({ at, out, volume }: Lump): readonly number[] => [
  Math.round(at.x * PLACE), Math.round(at.y * PLACE), Math.round(at.z * PLACE), Math.round(out.x * FACING), Math.round(out.y * FACING), Math.round(out.z * FACING), Math.round(volume * VOLUME),
]

/** Null for anything that is not a lump in this forest, whoever says so. */
export const parseLump = (raw: unknown): Lump | null => {
  if (!Array.isArray(raw) || raw.length !== 7 || !raw.every(Number.isInteger)) return null
  const [x, y, z, a, b, c, volume] = raw as readonly number[]
  const lump = { at: vec3(x! / PLACE, y! / PLACE, z! / PLACE), out: vec3(a! / FACING, b! / FACING, c! / FACING), volume: volume! / VOLUME }
  const { at, out } = lump
  const facing = Math.hypot(out.x, out.y, out.z)
  const isInForest = at.x >= WORLD.minX && at.x <= WORLD.maxX && Math.abs(at.z) <= WORLD.halfZ && Math.abs(at.y) <= HIGHEST
  return isInForest && facing > 0.9 && facing < 1.1 && Math.abs(lump.volume) <= MOST ? lump : null
}

/** Rows from outside, no more than `most`, or null if any of them is wrong. */
export const parseLumps = (raw: unknown, most: number): readonly Lump[] | null => {
  if (!Array.isArray(raw) || raw.length > most) return null
  const lumps = raw.map(parseLump)
  return lumps.every((lump) => lump !== null) ? lumps : null
}
