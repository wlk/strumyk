import { lerp, vec3, type Vec3 } from '../../core/math'
import type { Layout } from '../../world/layout'
import { distanceToWalls } from '../../world/site'
import { streamDistance } from '../../world/stream'
import { trunkPieces, type TrunkPiece } from '../../world/treeShapes'
import { collect, evened } from './rows'

/** The camera keeps this far from the bark of every trunk, and from the walls of the tower, metres. */
const CLEAR = { bark: 1, walls: 4.5 } as const
/** Trees further from the stream than this never reach the way, however they lean. */
const TREES_WITHIN = 16
/** Trunks are looked up by stretches of this length, metres. */
const CELL = 4

/** A trunk with all its stems, and the box around it with the room it needs. */
interface Trunk { readonly pieces: readonly TrunkPiece[]; readonly minX: number; readonly maxX: number; readonly minZ: number; readonly maxZ: number }
/** The trunks near the stream: all of them, and by the stretches that they lean over. */
export interface Trunks { readonly all: readonly Trunk[]; readonly cells: ReadonlyMap<number, readonly Trunk[]> }

export const trunksOf = ({ trees }: Layout): Trunks => {
  const cells = new Map<number, Trunk[]>()
  const all = trees.filter(({ x, z }) => Math.abs(streamDistance(x, z)) <= TREES_WITHIN).flatMap((tree): readonly Trunk[] => {
    const pieces = trunkPieces(tree)
    if (pieces.length === 0) return []
    const ends = pieces.flatMap(({ a, b, radius }) => [{ ...a, radius }, { ...b, radius }])
    return [{
      pieces,
      minX: Math.min(...ends.map(({ x, radius }) => x - radius)) - CLEAR.bark, maxX: Math.max(...ends.map(({ x, radius }) => x + radius)) + CLEAR.bark,
      minZ: Math.min(...ends.map(({ z, radius }) => z - radius)) - CLEAR.bark, maxZ: Math.max(...ends.map(({ z, radius }) => z + radius)) + CLEAR.bark,
    }]
  })
  for (const trunk of all) for (let cell = Math.floor(trunk.minX / CELL); cell <= Math.floor(trunk.maxX / CELL); cell++) collect(cells, cell, trunk)
  return { all, cells }
}

/** Metres from a point to the straight piece between two others. */
const toPiece = (p: Vec3, a: Vec3, b: Vec3): number => {
  const [wx, wy, wz, fx, fy, fz] = [b.x - a.x, b.y - a.y, b.z - a.z, p.x - a.x, p.y - a.y, p.z - a.z]
  const t = Math.min(1, Math.max(0, (fx * wx + fy * wy + fz * wz) / Math.max(1e-9, wx * wx + wy * wy + wz * wz)))
  return Math.hypot(fx - wx * t, fy - wy * t, fz - wz * t)
}

/** How many metres of room are missing between a place and the nearest bark. Below zero there is enough. */
const missing = ({ cells }: Trunks, p: Vec3): number => {
  let most = -Infinity
  for (const { pieces, minX, maxX, minZ, maxZ } of cells.get(Math.floor(p.x / CELL)) ?? []) {
    if (p.x < minX || p.x > maxX || p.z < minZ || p.z > maxZ) continue
    for (const { a, b, radius } of pieces) most = Math.max(most, radius + CLEAR.bark - toPiece(p, a, b))
  }
  return most
}

/** Steps aside are tried up to this many times the missing room. */
const TRIES = 4

/** The smallest step across the world that leaves a place enough room, or the best one that was tried. */
const stepAside = (trunks: Trunks, p: Vec3): number => {
  const lacking = missing(trunks, p)
  if (lacking <= 0) return 0
  let [best, left] = [0, lacking]
  for (let n = 1; n <= TRIES && left > 0; n++) for (const side of [1, -1]) {
    const step = side * n * lacking
    const still = missing(trunks, vec3(p.x, p.y, p.z + step))
    if (still < left) [best, left] = [step, still]
  }
  return best
}

/** A step aside is spread over this many metres along the way, so that it becomes a bend. */
const BEND = 8

/** The way with a bend around every trunk that is still too close. `grain`: metres between two places of the way. */
export const aside = (xs: Float64Array, y: Float64Array, z: Float64Array, trunks: Trunks, grain: number): Float64Array => {
  const steps = xs.map((x, n) => stepAside(trunks, vec3(x, y[n]!, z[n]!)))
  const reach = Math.round(BEND / grain)
  return z.map((across, n) => {
    let [right, left] = [0, 0]
    for (let m = Math.max(0, n - reach); m <= Math.min(xs.length - 1, n + reach); m++) {
      const step = steps[m]! * Math.cos((Math.PI / 2) * (Math.abs(m - n) / reach)) ** 2
      if (step > right) right = step
      else if (step < left) left = step
    }
    return across + right + left
  })
}

/** A trunk where the camera passes it, seen from above. */
interface Disc { readonly x: number; readonly z: number; readonly r: number }
/** A trunk is in the way where it is no more than this far above or below the camera, metres. */
const LEVEL = 1.3

/** All trunks at the height of the camera, by the metre of the stream they stand at. */
const discsOf = ({ all }: Trunks, heightAt: (x: number) => number): ReadonlyMap<number, readonly Disc[]> => {
  const cells = new Map<number, Disc[]>()
  for (const { pieces, minX, maxX } of all) {
    const level = heightAt((minX + maxX) / 2)
    for (const { a, b, radius } of pieces) for (const t of [0, 0.5, 1]) {
      if (Math.abs(lerp(a.y, b.y, t) - level) > LEVEL) continue
      const disc = { x: lerp(a.x, b.x, t), z: lerp(a.z, b.z, t), r: radius }
      collect(cells, Math.floor(disc.x), disc)
    }
  }
  return cells
}

/**
 * The search for a way between the trunks: the way is tried every `step` metres along, up to `side` metres to both
 * sides in steps of `grid`, and may move aside by `steepest` metres per metre.
 */
const SEARCH = { step: 1, side: 6, grid: 0.25, steepest: 0.5 } as const
/**
 * What a way costs. Bark closer than `room` metres costs `near` for every metre missing, squared, and so does every
 * metre away from the planned way, with `away`, and every turn, with `turn`. Through a trunk no way leads.
 */
const COST = { room: 2.6, near: 6, away: 0.03, turn: 5, blocked: 1e6 } as const
/** The found way is rounded over so many metres, twice. */
const ROUNDED = 3

/**
 * The way with wide bends around the trunks. Among all ways near the planned one, this is the one that keeps best away
 * from bark with the fewest turns: it knows early on which side of a tree to pass, where single steps aside would wind.
 */
export const betweenTrunks = (xs: Float64Array, y: Float64Array, z: Float64Array, trunks: Trunks, grain: number): Float64Array => {
  const stride = Math.max(1, Math.round(SEARCH.step / grain))
  const columns = Math.floor((xs.length - 1) / stride) + 1
  const half = Math.round(SEARCH.side / SEARCH.grid)
  const [width, reach] = [2 * half + 1, Math.max(1, Math.round((SEARCH.steepest * SEARCH.step) / SEARCH.grid))]
  const discs = discsOf(trunks, (x) => y[Math.min(xs.length - 1, Math.max(0, Math.round((xs[0]! - x) / grain)))]!)
  const around = Math.ceil(COST.room + 1)

  /** What it costs to be at each place across the way, in one column. */
  const costsAt = (column: number): Float64Array => {
    const [x, middle] = [xs[column * stride]!, z[column * stride]!]
    const costs = Float64Array.from({ length: width }, (_, j) => {
      const off = (j - half) * SEARCH.grid
      return COST.away * off * off + (distanceToWalls(x, middle + off) < CLEAR.walls ? COST.blocked : 0)
    })
    for (let cell = Math.floor(x) - around; cell <= Math.floor(x) + around; cell++) for (const disc of discs.get(cell) ?? []) {
      const dx = disc.x - x
      if (Math.abs(dx) > COST.room + disc.r) continue
      const [first, last] = [Math.ceil((disc.z - COST.room - disc.r - middle) / SEARCH.grid) + half, Math.floor((disc.z + COST.room + disc.r - middle) / SEARCH.grid) + half]
      for (let j = Math.max(0, first); j <= Math.min(width - 1, last); j++) {
        const room = Math.hypot(dx, middle + (j - half) * SEARCH.grid - disc.z) - disc.r
        if (room < CLEAR.bark) costs[j] = costs[j]! + COST.blocked
        else if (room < COST.room) costs[j] = costs[j]! + COST.near * (COST.room - room) ** 2
      }
    }
    return costs
  }

  // The cheapest way to every place of a column, and where it came from: buffers that are filled in place.
  const from = new Int8Array(columns * width)
  let best = costsAt(0)
  for (let column = 1; column < columns; column++) {
    const [costs, before] = [costsAt(column), best]
    best = costs.map((cost, j) => {
      let [least, came] = [Infinity, 0]
      for (let k = Math.max(0, j - reach); k <= Math.min(width - 1, j + reach); k++) {
        const total = before[k]! + COST.turn * (((j - k) * SEARCH.grid) / SEARCH.step) ** 2
        if (total < least) [least, came] = [total, k - j]
      }
      from[column * width + j] = came
      return cost + least
    })
  }
  const offsets = new Float64Array(columns)
  let j = best.indexOf(Math.min(...best))
  for (let column = columns - 1; column >= 0; column--) {
    offsets[column] = (j - half) * SEARCH.grid
    j += from[column * width + j]!
  }
  const rounding = Math.round(ROUNDED / grain)
  const moved = xs.map((_, n) => {
    const at = Math.min(columns - 1, n / stride)
    const column = Math.min(columns - 2, Math.floor(at))
    return columns < 2 ? offsets[0]! : lerp(offsets[column]!, offsets[column + 1]!, at - column)
  })
  return evened(evened(moved, rounding), rounding).map((offset, n) => z[n]! + offset)
}
