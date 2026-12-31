import { clamp, clamp01 } from '../core/math'
import { gridStops, LEVELS } from './gridLevels'
import { DEEPEST, litterOver } from './litter'
import { litterBelow } from './litterKinds'
import { WORLD } from './stream'
import { drawnHeight, terrainMasks } from './terrain'
import { SPECIES } from './treeSkeleton'
import type { TreeIndex } from './woods'

/** Steps of the fine grid along one strip, and how many of them one step of a coarse strip is. */
export const STRIP_STEPS = 100
export const COARSE_STEP = 2 ** LEVELS.length
/** The strips go on below the land beside them, so that no crack opens where that is drawn with fewer points: so far out, and so deep, metres. */
const HEM = { out: 0.3, down: 0.5 } as const
/** Distance over which cuts and hollows are seen as such, metres. */
export const HOLLOW = 0.5
/** The dark foot of no tree reaches further than this, metres. */
const WIDEST_FOOT = 5

/** Points of the ground over the grid for water and digging. Beside it lies the land, see land/tiles.ts. */
export interface TerrainGrid {
  readonly cell: number
  readonly from: number
  /** Length of a strip, metres, and how many there are. */
  readonly length: number
  readonly strips: number
  readonly across: Float64Array
  /** First and last of the evenly spaced points across. */
  readonly even: readonly [number, number]
}

export const terrainGrid = (cell: number): TerrainGrid => {
  const cells = Math.round((WORLD.halfZ * 2) / cell)
  const inner = Array.from({ length: cells + 1 }, (_, k) => WORLD.halfZ * ((2 * k) / cells - 1))
  const length = STRIP_STEPS * cell
  return {
    cell, length, from: WORLD.farMinX, strips: Math.ceil((WORLD.farMaxX - WORLD.farMinX) / length),
    across: Float64Array.from([-WORLD.halfZ - HEM.out, ...inner, WORLD.halfZ + HEM.out]),
    even: [1, cells + 1],
  }
}

/** What the graphics card needs for every point of a strip, row by row. */
export interface StripPoints {
  readonly rows: number
  readonly columns: number
  readonly even: readonly [number, number]
  readonly position: Float32Array
  readonly normal: Float32Array
  /** Sand, soil, moss, kind of litter, 0..255. */
  readonly mask: Uint8Array
  /**
   * Mud, trodden leaves, grass, and where in a cut a point lies, 0..255: near 255 at its upper edge, near 0 at its foot, and in
   * the middle on level ground and on even slopes.
   */
  readonly cover: Uint8Array
  /** Darker ground at the foot of trees and in cuts. */
  readonly shade: Float32Array
  /** How level the ground is around, up to 1: like the height of the normal, but without the steps of the grid. */
  readonly level: Float32Array
  /** How deep loose leaves lie, as a share of the deepest: 0..1. */
  readonly litter: Float32Array
}

/** The points with a margin around them, which slopes and shade are worked out from. */
interface Patch { readonly xs: Float64Array; readonly zs: Float64Array; readonly heights: Float32Array; readonly margin: number }

function* measure(grid: TerrainGrid, n: number, step: number): Generator<void, Patch> {
  const margin = Math.max(1, Math.round(HOLLOW / (grid.cell * step)))
  const zs = step === 1 ? grid.across : Float64Array.from(gridStops(grid.across.length, grid.even, LEVELS.length), (k) => grid.across[k]!)
  const xs = Float64Array.from({ length: STRIP_STEPS / step + 1 + margin * 2 }, (_, r) => grid.from + (n * STRIP_STEPS + (r - margin) * step) * grid.cell)
  const heights = new Float32Array(xs.length * zs.length)
  for (let r = 0; r < xs.length; r++) {
    for (let k = 0; k < zs.length; k++) heights[r * zs.length + k] = drawnHeight(xs[r]!, zs[k]!)
    yield
  }
  return { xs, zs, heights, margin }
}

/** How far a point lies above the ground around it, metres; below zero in hollows. */
const riseAt = ({ zs, heights, margin }: Patch, r: number, k: number): number => {
  const nz = zs.length
  if (k < margin || k >= nz - margin || zs[k + margin]! - zs[k - margin]! > 3) return 0
  const c = r * nz + k
  return heights[c]! - (heights[c - margin]! + heights[c + margin]! + heights[c - margin * nz]! + heights[c + margin * nz]!) / 4
}
/** How much light the shape of the ground around takes away or adds. */
const hollowShade = (rise: number): number => clamp(1 + rise * 1.5, 0.45, 1.06)
/** A point that rises so many metres above what is `HOLLOW` away from it is the very edge of a cut. */
const EDGE = 0.22
export const placeInCut = (rise: number): number => clamp01(0.5 + rise / EDGE / 2)

/** Slope between points some way apart, so that a steep bank has a smooth outline. */
const levelAround = ({ xs, zs, heights, margin }: Patch, row: number, k: number): number => {
  const nz = zs.length
  const reach = Math.max(1, Math.round(margin * 0.4))
  const [k0, k1] = [Math.max(0, k - reach), Math.min(nz - 1, k + reach)]
  const height = (r: number, across: number): number => heights[r * nz + across]!
  const sx = (height(row + reach, k0) + height(row + reach, k) + height(row + reach, k1) - height(row - reach, k0) - height(row - reach, k) - height(row - reach, k1)) / 3 / (xs[row + reach]! - xs[row - reach]!)
  const sz = (height(row - reach, k1) + height(row, k1) + height(row + reach, k1) - height(row - reach, k0) - height(row, k0) - height(row + reach, k0)) / 3 / (zs[k1]! - zs[k0]!)
  return 1 / Math.hypot(sx, 1, sz)
}

const firstAbove = (line: Float64Array, v: number): number => {
  let [lo, hi] = [0, line.length]
  while (lo < hi) { const mid = (lo + hi) >> 1; if (line[mid]! > v) hi = mid; else lo = mid + 1 }
  return lo
}

export const darkenFeet = ({ shade, rows }: Pick<StripPoints, 'rows' | 'shade'>, { xs, zs, margin }: Omit<Patch, 'heights'>, trees: TreeIndex): void => {
  const [from, to] = [xs[margin]!, xs[margin + rows - 1]!]
  for (const tree of trees.between(from - WIDEST_FOOT, to + WIDEST_FOOT)) {
    const species = SPECIES[tree.species]!
    const reach = 0.35 + (species.radius + species.footprint) * tree.scale * 2.6
    for (let r = Math.max(0, firstAbove(xs, tree.x - reach * 2) - margin); r < rows && xs[r + margin]! < tree.x + reach * 2; r++) {
      for (let k = firstAbove(zs, tree.z - reach * 2); k < zs.length && zs[k]! < tree.z + reach * 2; k++) {
        const d = Math.hypot(xs[r + margin]! - tree.x, zs[k]! - tree.z) / reach
        shade[r * zs.length + k]! *= 1 - 0.55 * Math.exp(-d * d)
      }
    }
  }
}

/** What fallen leaves on a piece of ground are like, and how deep they lie. */
interface Litter { readonly kindAt: ReturnType<typeof litterBelow>; readonly depthAt: ReturnType<typeof litterOver> }

const writeRow = (points: StripPoints, patch: Patch, { kindAt, depthAt }: Litter, r: number): void => {
  const { xs, zs, heights, margin } = patch
  const nz = zs.length
  const row = r + margin
  for (let k = 0; k < nz; k++) {
    const c = row * nz + k
    const v = r * nz + k
    const [k0, k1] = [Math.max(0, k - 1), Math.min(nz - 1, k + 1)]
    const sx = (heights[c + nz]! - heights[c - nz]!) / (xs[row + 1]! - xs[row - 1]!)
    const sz = (heights[row * nz + k1]! - heights[row * nz + k0]!) / (zs[k1]! - zs[k0]!)
    const l = Math.hypot(sx, 1, sz)
    points.position.set([xs[row]!, heights[c]! - (k === 0 || k === nz - 1 ? HEM.down : 0), zs[k]!], v * 3)
    points.normal.set([-sx / l, 1 / l, -sz / l], v * 3)
    const m = terrainMasks(xs[row]!, zs[k]!, 1 / l)
    const rise = riseAt(patch, row, k)
    points.mask.set([m.sand * 255, m.soil * 255, m.moss * 255, kindAt(xs[row]!, zs[k]!, m.litter) * 255], v * 4)
    points.cover.set([m.mud * 255, m.trodden * 255, m.turf * 255, placeInCut(rise) * 255], v * 4)
    points.shade[v] = hollowShade(rise)
    points.level[v] = levelAround(patch, row, k)
    points.litter[v] = depthAt(xs[row]!, zs[k]!) / DEEPEST
  }
}

/** Work out strip `n`, one row between two pauses. Coarse strips use every `COARSE_STEP`th point of the fine ones. */
export function* makeStrip(grid: TerrainGrid, trees: TreeIndex, n: number, coarse: boolean): Generator<void, StripPoints> {
  const patch: Patch = yield* measure(grid, n, coarse ? COARSE_STEP : 1)
  const columns = patch.zs.length
  const rows = patch.xs.length - patch.margin * 2
  const count = rows * columns
  const first = grid.even[0]
  const points: StripPoints = {
    rows, columns, even: coarse ? [first, columns - 1 - first] : grid.even,
    position: new Float32Array(count * 3), normal: new Float32Array(count * 3), mask: new Uint8Array(count * 4), cover: new Uint8Array(count * 4), shade: new Float32Array(count), level: new Float32Array(count), litter: new Float32Array(count),
  }
  const [from, to, across] = [patch.xs[patch.margin]!, patch.xs[patch.margin + rows - 1]!, [grid.across[0]!, grid.across.at(-1)!] as const]
  const litter: Litter = { kindAt: litterBelow(trees, from, to, across), depthAt: litterOver(from, to, across) }
  for (let r = 0; r < rows; r++) {
    writeRow(points, patch, litter, r)
    yield
  }
  darkenFeet(points, patch, trees)
  return points
}
