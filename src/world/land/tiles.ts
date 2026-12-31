import { clamp } from '../../core/math'
import { DEEPEST, litterDepth } from '../litter'
import { litterBelow } from '../litterKinds'
import { WORLD } from '../stream'
import { prepareLand, terrainHeight, terrainMasks } from '../terrain'
import { darkenFeet, HOLLOW, placeInCut, type StripPoints } from '../terrainStrips'
import type { TreeIndex } from '../woods'
import { MESH } from './net'

/** The land is drawn in square tiles of this side, metres. */
export const LAND_TILE = 32
/**
 * Side of the meshes of a tile, and up to which distance from the player it is drawn like that, metres. The finest ones are the very
 * triangles one walks on.
 */
export const LAND_LEVELS: readonly { readonly mesh: number; readonly until: number }[] = [
  { mesh: MESH, until: 30 }, { mesh: 1, until: 68 }, { mesh: 2, until: 125 }, { mesh: 4, until: 215 },
]
/** Where the rows of tiles begin and end, metres from the axis of the world: beside the grid for water and digging, on both sides. */
export const LAND_ROWS: readonly (readonly [from: number, to: number])[] = Array.from({ length: Math.ceil((WORLD.farHalfZ - WORLD.halfZ) / LAND_TILE) }, (_, n) => WORLD.halfZ + n * LAND_TILE)
  .flatMap((from) => [[from, from + LAND_TILE], [-from - LAND_TILE, -from]] as const)
/** Tiles hang down a little at their edges: no crack may open beside one with other meshes. Metres, and metres for every metre of a mesh. */
const HEM = { least: 0.3, perMesh: 0.35 } as const
/** Points between two pauses. */
const AT_ONCE = 70

/** Drifts of leaves are hardly longer than the widest meshes. So every point stands for all the ground around it, looked at every so many metres, or tiles far away would have them elsewhere. */
const DRIFTS_EVERY = 1
const litterAround = (x: number, z: number, mesh: number): number => {
  const looks = Math.max(1, Math.round(mesh / DRIFTS_EVERY))
  const aside = (n: number): number => ((n + 0.5) / looks - 0.5) * mesh
  let sum = 0
  for (let i = 0; i < looks; i++) for (let k = 0; k < looks; k++) sum += litterDepth(x + aside(i), z + aside(k))
  return sum / looks ** 2
}

/** Points of one tile, row by row, with a hem all around. Its number and row say where it lies. */
export function* makeLandTile(trees: TreeIndex, minX: number, minZ: number, mesh: number): Generator<void, StripPoints> {
  const cells = LAND_TILE / mesh
  const lines = cells + 3
  // The hem lies below the outermost points: they are there twice.
  const along = (from: number): Float64Array => Float64Array.from({ length: lines }, (_, n) => from + clamp(n - 1, 0, cells) * mesh)
  const [xs, zs] = [along(minX), along(minZ)]
  if (mesh === MESH) yield* prepareLand({ minX, maxX: minX + LAND_TILE, minZ, maxZ: minZ + LAND_TILE })
  const count = lines * lines
  const points: StripPoints = {
    rows: lines, columns: lines, even: [0, lines - 1],
    position: new Float32Array(count * 3), normal: new Float32Array(count * 3), mask: new Uint8Array(count * 4), cover: new Uint8Array(count * 4), shade: new Float32Array(count).fill(1), level: new Float32Array(count), litter: new Float32Array(count),
  }
  const litterAt = litterBelow(trees, minX, minX + LAND_TILE, [minZ, minZ + LAND_TILE])
  const isHem = (n: number): boolean => n === 0 || n === lines - 1
  const hem = HEM.least + HEM.perMesh * mesh
  for (let v = 0; v < count; v++) {
    if (v % AT_ONCE === 0) yield
    const [r, k] = [Math.floor(v / lines), v % lines]
    const [x, z] = [xs[r]!, zs[k]!]
    const here = terrainHeight(x, z)
    const [before, after, left, right] = [terrainHeight(x - mesh, z), terrainHeight(x + mesh, z), terrainHeight(x, z - mesh), terrainHeight(x, z + mesh)]
    const [sx, sz] = [(after - before) / (2 * mesh), (right - left) / (2 * mesh)]
    const up = 1 / Math.hypot(sx, 1, sz)
    // Where the ground bends, it does so by as many metres more as one looks further. Straight out of the slope, or half of a high wall would be its edge.
    const rise = ((here - (before + after + left + right) / 4) * up * HOLLOW) / mesh
    points.position.set([x, here - (isHem(r) || isHem(k) ? hem : 0), z], v * 3)
    points.normal.set([-sx * up, up, -sz * up], v * 3)
    const m = terrainMasks(x, z, up)
    points.mask.set([m.sand * 255, m.soil * 255, m.moss * 255, litterAt(x, z, m.litter) * 255], v * 4)
    points.cover.set([m.mud * 255, m.trodden * 255, m.turf * 255, placeInCut(rise) * 255], v * 4)
    points.level[v] = up
    points.litter[v] = litterAround(x, z, mesh) / DEEPEST
  }
  yield
  darkenFeet(points, { xs, zs, margin: 0 }, trees)
  return points
}
