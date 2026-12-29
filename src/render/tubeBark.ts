import { cross, dot, normalize, sub, vec3, type Vec3 } from '../core/math'
import { fbm2 } from '../core/noise'
import type { BranchNode } from '../world/treeSkeleton'

/** Metres of bark covered by one texture tile. */
export const TILE = 0.85

/** Lumps per radius around, and per node along. */
const LUMPS = { around: 1.5, along: 0.45 } as const
/** Lumps and dents, -1..1. Goes once around without a seam. */
export const lumpAt = (angle: number, i: number, phase: number): number => 2 * fbm2(Math.cos(angle) * LUMPS.around + phase * 3.1, Math.sin(angle) * LUMPS.around + i * LUMPS.along, 4)

/** The part of a mesh that belongs to one tube: its first corner, its first number in the list of triangles, and its rings with so many corners each. */
export interface Stretch { readonly corner: number; readonly index: number; readonly ring: number; readonly rings: number }

/** Light follows the lumps: the mean of the faces around each corner. Rings begin and end at the same place. */
export const bendNormals = ({ position, normal, index }: { readonly position: readonly number[]; readonly normal: number[]; readonly index: readonly number[] }, { corner: first, index: from, ring, rings }: Stretch): void => {
  const at = (v: number): Vec3 => vec3(position[v * 3]!, position[v * 3 + 1]!, position[v * 3 + 2]!)
  const sums = new Float64Array(ring * rings * 3)
  const twin = (v: number): number => ((v - first) % ring === ring - 1 ? v - ring + 1 : v)
  for (let i = from; i < index.length; i += 3) {
    const [a, b, c] = [index[i]!, index[i + 1]!, index[i + 2]!]
    const face = cross(sub(at(b), at(a)), sub(at(c), at(a)))
    for (const v of [a, b, c]) {
      const n = (twin(v) - first) * 3
      sums[n] = sums[n]! + face.x
      sums[n + 1] = sums[n + 1]! + face.y
      sums[n + 2] = sums[n + 2]! + face.z
    }
  }
  for (let v = first; v < first + ring * rings; v++) {
    const n = (twin(v) - first) * 3
    const { x, y, z } = normalize(vec3(sums[n]!, sums[n + 1]!, sums[n + 2]!))
    normal[v * 3] = x
    normal[v * 3 + 1] = y
    normal[v * 3 + 2] = z
  }
}

/** Clods are at least this rough. Bark has smaller dents, and goes around also the shortest stump. */
const CLOD = 0.08
/** How much the texture of a clod also moves along its axis, or it would be drawn out on the sides. */
const SLANT = 0.6
/** Where a point of the surface lies in the texture. */
export type Across = (point: Vec3) => readonly [u: number, v: number]
/**
 * Clods of earth are thicker than long, and round at both ends: bark goes around a trunk, but around a clod the texture would
 * shrink to rays. It is laid across the whole clod instead. Null for everything that is longer.
 */
export const acrossClod = (nodes: readonly BranchNode[], rough = 0): Across | null => {
  const way = sub(nodes.at(-1)!, nodes[0]!)
  if (rough < CLOD || Math.hypot(way.x, way.y, way.z) > 2 * Math.max(...nodes.map(({ r }) => r))) return null
  const axis = normalize(way)
  const aside = normalize(cross(axis, Math.abs(axis.y) < 0.9 ? vec3(0, 1, 0) : vec3(0, 0, 1)))
  const up = cross(axis, aside)
  return (point) => {
    const along = dot(point, axis) * SLANT
    return [(dot(point, aside) + along) / TILE, (dot(point, up) + along) / TILE]
  }
}
