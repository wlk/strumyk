import { lerp } from '../core/math'
import { WORLD } from './stream'
import { SPECIES } from './treeSkeleton'
import type { TreeIndex } from './woods'

/** Kinds of litter that look different from afar. */
export type LitterKind = 'hornbeam' | 'mixed' | 'beech' | 'oak'
/** What the litter is made of, as one number: neighbours in this order blend into each other. */
export const LITTER_OF: Readonly<Record<LitterKind, number>> = { hornbeam: 0, mixed: 0.33, beech: 0.67, oak: 1 }

/** What lies below the crowns of the species. Young trees and bushes have too few leaves to change the ground. */
export const LEAVES_BELOW: Readonly<Record<string, LitterKind>> = {
  alder: 'mixed',
  beech: 'beech',
  bentBeech: 'beech',
  brokenBeech: 'beech',
  crooked: 'oak',
  hornbeam: 'hornbeam',
  lime: 'mixed',
  limeCluster: 'mixed',
  oak: 'oak',
  twinBeech: 'beech',
  twinOak: 'oak',
}

/** Most leaves of a tree lie this far from its trunk, metres, and beyond so many times that hardly any do. */
const CROWN = { reach: 3, last: 2.2 } as const
/** What the wind brings from elsewhere, compared to the leaves right below a tree. */
const FROM_ELSEWHERE = 0.3
/** Distance between the places where the leaves are counted, metres. In between the numbers change evenly. */
const STEP = 1

/**
 * The kind of litter between `from` and `to` along the stream, and between two places across it. `usual` is what lies there without the trees.
 * The places for counting are the same for every stretch, so that neighbours agree at their border.
 */
export const litterBelow = (trees: TreeIndex, from: number, to: number, [minZ, maxZ]: readonly [number, number] = [-WORLD.farHalfZ, WORLD.farHalfZ]): ((x: number, z: number, usual: number) => number) => {
  const [firstX, firstZ] = [Math.floor(from / STEP), Math.floor(minZ / STEP) - 1]
  const [rows, columns] = [Math.ceil(to / STEP) - firstX + 2, Math.ceil(maxZ / STEP) - firstZ + 2]
  const leaves = new Float32Array(rows * columns)
  const kinds = new Float32Array(rows * columns)
  const margin = CROWN.reach * CROWN.last * 2
  for (const { species, scale, x, z } of trees.between(from - margin, to + margin)) {
    const own = LEAVES_BELOW[SPECIES[species]!.name]
    if (!own) continue
    const reach = CROWN.reach * scale
    const wide = Math.ceil((reach * CROWN.last) / STEP)
    const [r0, k0] = [Math.round(x / STEP) - firstX, Math.round(z / STEP) - firstZ]
    for (let r = Math.max(0, r0 - wide); r <= Math.min(rows - 1, r0 + wide); r++) for (let k = Math.max(0, k0 - wide); k <= Math.min(columns - 1, k0 + wide); k++) {
      const away = Math.hypot((r + firstX) * STEP - x, (k + firstZ) * STEP - z) / reach
      if (away > CROWN.last) continue
      const share = Math.exp(-away * away)
      leaves[r * columns + k]! += share
      kinds[r * columns + k]! += share * LITTER_OF[own]
    }
  }
  return (x, z, usual) => {
    const [fr, fk] = [Math.min(rows - 1.001, Math.max(0, x / STEP - firstX)), Math.min(columns - 1.001, Math.max(0, z / STEP - firstZ))]
    const [r, k] = [Math.floor(fr), Math.floor(fk)]
    const at = (values: Float32Array): number => {
      const c = r * columns + k
      return lerp(lerp(values[c]!, values[c + 1]!, fk - k), lerp(values[c + columns]!, values[c + columns + 1]!, fk - k), fr - r)
    }
    const own = at(leaves)
    return own === 0 ? usual : (usual * FROM_ELSEWHERE + at(kinds)) / (FROM_ELSEWHERE + own)
  }
}
