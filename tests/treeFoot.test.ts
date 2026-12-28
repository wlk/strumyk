import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { quatInverse, rotate, scale, sub, vec3 } from '../src/core/math'
import { tubesOf } from '../src/render/treeTubes'
import { buildTubes } from '../src/render/tubes'
import { isClimbable, onTrunk } from '../src/sim/fauna/climbing'
import { createLayout } from '../src/world/layout'
import { TREE_SHAPES, treeRotation } from '../src/world/treeShapes'
import { SPECIES } from '../src/world/treeSkeleton'

const climbable = createLayout().trees.filter(isClimbable)
const kinds = [...new Map(climbable.map((tree) => [`${tree.species}:${tree.shape}`, tree])).values()]

describe('paws on a trunk', () => {
  it.each(kinds.map((tree) => [SPECIES[tree.species]!.name, tree] as const))('stay on the bark that is drawn, also above the roots: %s', (_, tree) => {
    const skeleton = TREE_SHAPES[tree.species]![tree.shape]!
    const trunk = tubesOf(skeleton, SPECIES[tree.species]!, { sides: [48], skip: [1], levels: 0 })
    const bark = new THREE.Mesh(buildTubes(trunk), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }))
    for (const height of [0.12, 0.3, 0.6, 1.4, 3]) for (let angle = 0; angle < 6; angle += 0.5) {
      const { at, up } = onTrunk(tree, height, angle)
      const back = quatInverse(treeRotation(tree))
      const local = scale(rotate(back, sub(at, vec3(tree.x, tree.y, tree.z))), 1 / tree.scale)
      const inward = rotate(back, scale(up!, -1))
      // From a metre outside toward the trunk.
      const from = new THREE.Vector3(local.x - inward.x, local.y - inward.y, local.z - inward.z)
      const hit = new THREE.Raycaster(from, new THREE.Vector3(inward.x, inward.y, inward.z)).intersectObject(bark)[0]
      const above = (hit!.distance - 1) * tree.scale
      expect(above, `height ${height}, angle ${angle}`).toBeGreaterThan(-0.035)
      expect(above, `height ${height}, angle ${angle}`).toBeLessThan(0.06)
    }
  })
})
