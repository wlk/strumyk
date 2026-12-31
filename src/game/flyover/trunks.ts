import { collect } from '../../core/cells'
import { clamp01, lerp, vec3, type Vec3 } from '../../core/math'
import { nearestIn } from '../../core/tables'
import type { Layout } from '../../world/layout'
import { distanceToWalls } from '../../world/site'
import { trunkPieces, type TrunkPiece } from '../../world/treeShapes'
import type { Bounds } from './glide'

/** The camera keeps this far from the bark of every trunk, and from the walls of the tower, metres. */
const CLEAR = { bark: 1.1, walls: 4.5 } as const
/** Trees further from the planned way than this never reach it, however they lean, metres. */
const TREES_WITHIN = 16
/** Trunks are looked up by stretches of this length, metres. */
const CELL = 4

/** A trunk with all its stems, and the box around it with the room it needs. */
interface Trunk { readonly pieces: readonly TrunkPiece[]; readonly minX: number; readonly maxX: number; readonly minZ: number; readonly maxZ: number }
/** The trunks near the way: all of them, and by the stretches that they lean over. */
export interface Trunks { readonly all: readonly Trunk[]; readonly cells: ReadonlyMap<number, readonly Trunk[]> }

/** `planned`: where the way is meant to be at a place along the stream, across the world. */
export const trunksOf = ({ trees }: Layout, planned: (x: number) => number): Trunks => {
  const cells = new Map<number, Trunk[]>()
  const all = trees.filter(({ x, z }) => Math.abs(z - planned(x)) <= TREES_WITHIN).flatMap((tree): readonly Trunk[] => {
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
  const t = clamp01((fx * wx + fy * wy + fz * wz) / Math.max(1e-9, wx * wx + wy * wy + wz * wz))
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

/** The room beside the way is looked for up to this far to both sides, in steps of `every`, metres. */
const LOOKED = { side: 5, every: 0.1 } as const

/** The free place nearest to a place of the way, across the world. The place itself if there is none. */
const nearestFree = (isFree: (across: number) => boolean, across: number): number => {
  for (let away = 0; away <= LOOKED.side; away += LOOKED.every) for (const side of [1, -1]) if (isFree(across + side * away)) return across + side * away
  return across
}

/** How far the camera may move to both sides of every place of a way before it comes too close to bark or walls. */
export const corridor = (xs: Float64Array, y: Float64Array, z: Float64Array, trunks: Trunks): Bounds => {
  const [low, high] = [new Float64Array(xs.length), new Float64Array(xs.length)]
  xs.forEach((x, n) => {
    const isFree = (across: number): boolean => missing(trunks, vec3(x, y[n]!, across)) <= 0 && distanceToWalls(x, across) >= CLEAR.walls
    const middle = nearestFree(isFree, z[n]!)
    const edge = (side: 1 | -1): number => {
      let away = 0
      while (away < LOOKED.side && isFree(middle + side * (away + LOOKED.every))) away += LOOKED.every
      return middle + side * away
    }
    low[n] = edge(-1)
    high[n] = edge(1)
  })
  return { low, high }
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
/** Places across the way: so many to each side, so many in all, and how many the way may move aside from one column to the next. */
const HALF = Math.round(SEARCH.side / SEARCH.grid)
const ACROSS = 2 * HALF + 1
const ASIDE = Math.max(1, Math.round((SEARCH.steepest * SEARCH.step) / SEARCH.grid))
/** Trunks further off than this do not count, metres. */
const AROUND = Math.ceil(COST.room + 1)

/** What it costs to be at each place across the way, whose middle is planned at x, z. */
const costsAt = (x: number, middle: number, discs: ReadonlyMap<number, readonly Disc[]>): Float64Array => {
  const costs = Float64Array.from({ length: ACROSS }, (_, j) => {
    const off = (j - HALF) * SEARCH.grid
    return COST.away * off * off + (distanceToWalls(x, middle + off) < CLEAR.walls ? COST.blocked : 0)
  })
  for (let cell = Math.floor(x) - AROUND; cell <= Math.floor(x) + AROUND; cell++) for (const disc of discs.get(cell) ?? []) {
    const dx = disc.x - x
    if (Math.abs(dx) > COST.room + disc.r) continue
    const [first, last] = [Math.ceil((disc.z - COST.room - disc.r - middle) / SEARCH.grid) + HALF, Math.floor((disc.z + COST.room + disc.r - middle) / SEARCH.grid) + HALF]
    for (let j = Math.max(0, first); j <= Math.min(ACROSS - 1, last); j++) {
      const room = Math.hypot(dx, middle + (j - HALF) * SEARCH.grid - disc.z) - disc.r
      if (room < CLEAR.bark) costs[j] = costs[j]! + COST.blocked
      else if (room < COST.room) costs[j] = costs[j]! + COST.near * (COST.room - room) ** 2
    }
  }
  return costs
}

/** How far aside the cheapest of all ways through these columns goes in each of them, metres. */
const cheapest = (columns: readonly Float64Array[]): Float64Array => {
  // The cheapest way to every place of a column, and where it came from: a buffer that is filled in place.
  const from = new Int8Array(columns.length * ACROSS)
  const best = columns.reduce((before, costs, column) => costs.map((cost, j) => {
    let [least, came] = [Infinity, 0]
    for (let k = Math.max(0, j - ASIDE); k <= Math.min(ACROSS - 1, j + ASIDE); k++) {
      const total = before[k]! + COST.turn * (((j - k) * SEARCH.grid) / SEARCH.step) ** 2
      if (total < least) [least, came] = [total, k - j]
    }
    from[column * ACROSS + j] = came
    return cost + least
  }))
  const offsets = new Float64Array(columns.length)
  let j = best.indexOf(Math.min(...best))
  for (let column = columns.length - 1; column >= 0; column--) {
    offsets[column] = (j - HALF) * SEARCH.grid
    j += from[column * ACROSS + j]!
  }
  return offsets
}

/**
 * On which side of every trunk to pass. Among all ways near the planned one, this is the one that keeps best away from bark
 * with the fewest turns. It has corners: how the camera glides along it is worked out afterwards.
 */
export const betweenTrunks = (xs: Float64Array, y: Float64Array, z: Float64Array, trunks: Trunks, grain: number): Float64Array => {
  const stride = Math.max(1, Math.round(SEARCH.step / grain))
  const columns = Math.floor((xs.length - 1) / stride) + 1
  const discs = discsOf(trunks, (x) => nearestIn(y, Math.round((xs[0]! - x) / grain)))
  const offsets = cheapest(Array.from({ length: columns }, (_, column) => costsAt(xs[column * stride]!, z[column * stride]!, discs)))
  return xs.map((_, n) => {
    const at = Math.min(columns - 1, n / stride)
    const column = Math.min(columns - 2, Math.floor(at))
    return z[n]! + (columns < 2 ? offsets[0]! : lerp(offsets[column]!, offsets[column + 1]!, at - column))
  })
}
