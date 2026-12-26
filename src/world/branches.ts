import { add, dot, rotate, scale, sub, vec3, type Quat, type Vec3 } from '../core/math'
import type { TreePlacement } from './layout'
import { TREE_SHAPES, treeRotation } from './treeShapes'

export interface BranchHit { readonly treeId: number; readonly point: Vec3; readonly distance: number }

/** A swing need not be exact: branches this close to the line are hit, metres. */
const WIDTH = 0.17
/** Trees further away have no branches within arm's length. */
export const CROWN = 6
const NEAREST = 0.35

const inverse = ({ x, y, z, w }: Quat): Quat => ({ x: -x, y: -y, z: -z, w })

/** The first branch or twig along a line, for blows with a stick. Trunks are part of the physics instead. */
export const branchOnRay = (trees: readonly TreePlacement[], from: Vec3, direction: Vec3, reach: number): BranchHit | null => {
  let best: BranchHit | null = null
  for (const tree of trees) {
    if (Math.abs(tree.x - from.x) > CROWN || Math.abs(tree.z - from.z) > CROWN) continue
    const turn = treeRotation(tree)
    const root = vec3(tree.x, tree.y, tree.z)
    // Turning the line into the space of the tree is cheaper than turning every twig.
    const origin = scale(rotate(inverse(turn), sub(from, root)), 1 / tree.scale)
    const line = rotate(inverse(turn), direction)
    const [width, limit] = [WIDTH / tree.scale, reach / tree.scale]
    for (const { nodes } of TREE_SHAPES[tree.species]![tree.shape]!.branches) for (const node of nodes) {
      const along = (node.x - origin.x) * line.x + (node.y - origin.y) * line.y + (node.z - origin.z) * line.z
      if (along < NEAREST / tree.scale || along > limit || (best && along * tree.scale >= best.distance)) continue
      const aside = sub(sub(node, origin), scale(line, along))
      if (dot(aside, aside) > width * width) continue
      best = { treeId: tree.id, distance: along * tree.scale, point: add(root, rotate(turn, scale(node, tree.scale))) }
    }
  }
  return best
}
