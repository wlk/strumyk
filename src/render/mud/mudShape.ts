import { quatInverse, rotate, vec3, type Vec3 } from '../../core/math'
import { noise2 } from '../../core/noise'
import { sizeOf, turnOf, type Lump } from '../../world/daub'
import { surfaceNet, type Shape, type Surface } from '../surfaceNets'

/** Mud is drawn in cubes of this size, and only those around a changed lump are made again. The net in them is so fine. Metres. */
export const CHUNK = 0.8
const CELL = 0.04
/** Lumps flow into each other: where two of them have the same surface, the mud is about two thirds of this thicker. Metres. */
const BLEND = 0.028
/** What hands and shovel leave behind: dents of these sizes, in waves per metre, and how deep they are, metres. */
const DENTS = [{ waves: 5, deep: 0.016 }, { waves: 12, deep: 0.012 }, { waves: 26, deep: 0.006 }] as const
/** Further away from it a lump changes nothing, metres. */
const REACH = 0.13
/** Points along each side of a cube, with two more around it: the net needs one, and its light another. */
const EDGE = 2
const POINTS = Math.round(CHUNK / CELL) + 1 + 2 * EDGE
/** Dents are only worked out this close to the surface, metres. */
const CLOSE = CELL * 3

/** A cube of the forest, counted from its corner. */
export type ChunkKey = `${number}:${number}:${number}`
const numberOf = (metres: number): number => Math.floor(metres / CHUNK)
/** With the cell that a cube shares with the next one. */
const reachOf = (lump: Lump): number => sizeOf(lump).wide + REACH + EDGE * CELL

/** All cubes in which a lump is to be seen. */
export const chunksOf = (lump: Lump): readonly ChunkKey[] => {
  const [reach, { x, y, z }] = [reachOf(lump), lump.at]
  const span = (at: number): readonly number[] => Array.from({ length: numberOf(at + reach) - numberOf(at - reach) + 1 }, (_, n) => numberOf(at - reach) + n)
  return span(x).flatMap((i) => span(y).flatMap((j) => span(z).map((k): ChunkKey => `${i}:${j}:${k}`)))
}
export const cornerOf = (key: ChunkKey): Vec3 => {
  const [i, j, k] = key.split(':').map(Number) as [number, number, number]
  return vec3(i * CHUNK, j * CHUNK, k * CHUNK)
}

/** How much mud there is at each point of a cube. Used again for every cube: many are made when a wall comes down. */
const amount = new Float32Array(POINTS ** 3)
const at = (i: number, j: number, k: number): number => i + POINTS * (j + POINTS * k)

/** Adds a flattened ball to the points around it. Sums do not depend on the order, so two cubes agree about their border. */
const addLump = (lump: Lump, corner: Vec3): void => {
  const { wide, thick } = sizeOf(lump)
  const back = quatInverse(turnOf(lump))
  // The axes of the lump, so that no point needs a vector of its own.
  const [u, v, w] = [rotate(back, vec3(1, 0, 0)), rotate(back, vec3(0, 1, 0)), rotate(back, vec3(0, 0, 1))]
  const middle = [lump.at.x - corner.x, lump.at.y - corner.y, lump.at.z - corner.z] as const
  const reach = wide + REACH
  const [from, to] = [middle.map((m) => Math.max(0, Math.ceil((m - reach) / CELL) + EDGE)), middle.map((m) => Math.min(POINTS - 1, Math.floor((m + reach) / CELL) + EDGE))] as [number[], number[]]
  for (let k = from[2]!; k <= to[2]!; k++) for (let j = from[1]!; j <= to[1]!; j++) for (let i = from[0]!; i <= to[0]!; i++) {
    const x = (i - EDGE) * CELL - middle[0]
    const y = (j - EDGE) * CELL - middle[1]
    const z = (k - EDGE) * CELL - middle[2]
    const a = (u.x * x + v.x * y + w.x * z) / wide
    const b = (u.y * x + v.y * y + w.y * z) / thick
    const c = (u.z * x + v.z * y + w.z * z) / wide
    const near = Math.sqrt(a * a + b * b + c * c)
    const steep = Math.sqrt((a * a + c * c) / (wide * wide) + (b * b) / (thick * thick))
    // About how far the point is from the surface, metres.
    const far = steep < 1e-6 ? -thick : (near * (near - 1)) / steep
    if (far < REACH) amount[at(i, j, k)]! += Math.exp(-far / BLEND)
  }
}
const dentAt = (x: number, y: number, z: number): number => {
  let sum = 0
  for (const { waves, deep } of DENTS) sum += deep * noise2((x + y * 0.7) * waves, (z - y * 0.6) * waves)
  return sum
}

/** One body of mud out of many lumps: metres from its surface for points in one cube, counted from its corner. Only good until the next call. */
export const mudShape = (corner: Vec3, lumps: Iterable<Lump>): Shape => {
  amount.fill(0)
  for (const lump of lumps) addLump(lump, corner)
  for (let k = 0; k < POINTS; k++) for (let j = 0; j < POINTS; j++) for (let i = 0; i < POINTS; i++) {
    const here = at(i, j, k)
    const far = amount[here]! > 0 ? Math.min(REACH, -BLEND * Math.log(amount[here]!)) : REACH
    amount[here] = Math.abs(far) > CLOSE ? far : far + dentAt(corner.x + (i - EDGE) * CELL, corner.y + (j - EDGE) * CELL, corner.z + (k - EDGE) * CELL)
  }
  return between
}

/** The value between the eight points around a place. */
const between: Shape = (x, y, z) => {
  const [p, q, r] = [x / CELL + EDGE, y / CELL + EDGE, z / CELL + EDGE]
  const i = Math.min(POINTS - 2, Math.max(0, Math.floor(p)))
  const j = Math.min(POINTS - 2, Math.max(0, Math.floor(q)))
  const k = Math.min(POINTS - 2, Math.max(0, Math.floor(r)))
  const [a, b, c] = [p - i, q - j, r - k]
  const row = (here: number): number => amount[here]! + (amount[here + 1]! - amount[here]!) * a
  const near = row(at(i, j, k)) * (1 - b) + row(at(i, j + 1, k)) * b
  return near + (row(at(i, j, k + 1)) * (1 - b) + row(at(i, j + 1, k + 1)) * b - near) * c
}

const NET = { min: [-CELL, -CELL, -CELL], max: [CHUNK + CELL, CHUNK + CELL, CHUNK + CELL] } as const

/** The surface of the mud in one cube, counted from its corner. Null where there is none. It fits to that of the next one without a gap. */
export const mudSurface = (key: ChunkKey, lumps: Iterable<Lump>): Surface | null => {
  const net = surfaceNet(mudShape(cornerOf(key), lumps), NET, CELL)
  return net.index.length > 0 ? net : null
}
