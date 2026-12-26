import { quatFromUp, quatFromYaw, quatMultiply, normalize, rotate, add, scale, vec3, type Quat, type Vec3 } from '../core/math'
import { createRandom } from '../core/random'
import type { TreePlacement } from './layout'
import { growTree, SHAPES_PER_SPECIES, SPECIES, type TreeSkeleton } from './treeSkeleton'

/** All grown trees, [species][shape]. */
export const TREE_SHAPES: readonly (readonly TreeSkeleton[])[] = SPECIES.map((species, s) =>
  Array.from({ length: SHAPES_PER_SPECIES }, (_, n) => growTree(species, createRandom(1000 + s * 37 + n * 911))))

export const treeRotation = (tree: TreePlacement): Quat =>
  quatMultiply(quatFromUp(normalize(vec3(Math.tan(tree.leanX), 1, Math.tan(tree.leanZ)))), quatFromYaw(tree.yaw))

export interface TrunkPiece { readonly a: Vec3; readonly b: Vec3; readonly radius: number }

/** Trunk segments a player or a thrown rock can hit, in world space. */
export const trunkPieces = (tree: TreePlacement, upTo = 9): readonly TrunkPiece[] => {
  const rotation = treeRotation(tree)
  const place = (p: Vec3): Vec3 => add(vec3(tree.x, tree.y, tree.z), rotate(rotation, scale(p, tree.scale)))
  return TREE_SHAPES[tree.species]![tree.shape]!.stems.flatMap((nodes) =>
    nodes.slice(1).flatMap((b, i) => {
      const a = nodes[i]!
      const radius = ((a.r + b.r) / 2) * tree.scale
      if (a.y * tree.scale > upTo || radius < 0.012) return []
      const start = i === 0 ? vec3(a.x, a.y - 0.5, a.z) : a
      return [{ a: place(start), b: place(b), radius }]
    }))
}
