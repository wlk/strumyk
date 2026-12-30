import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { cross, distance, dot, length, normalize, scale, sub, vec3, type Vec3 } from '../src/core/math'
import { buildTubes } from '../src/render/tubes'
import { tubeOf } from '../src/render/woodTubes'
import { createLayout, type FallenWood } from '../src/world/layout'
import { fungiOnWood } from '../src/world/mushrooms'

const layout = createLayout()
const known = new Set(layout.spots.wood)
const lying = layout.wood.filter(({ solid, form }) => solid && form)
const meshOf = (piece: FallenWood): THREE.Mesh => new THREE.Mesh(buildTubes([tubeOf(piece, 1)]), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }))
const middleNear = ({ nodes }: FallenWood, p: Vec3): { readonly at: Vec3; readonly r: number } => nodes.slice(1).map((b, i) => {
  const a = nodes[i]!
  const way = sub(b, a)
  const t = Math.min(1, Math.max(0, dot(sub(p, a), way) / dot(way, way)))
  return { at: vec3(a.x + way.x * t, a.y + way.y * t, a.z + way.z * t), r: a.r + (b.r - a.r) * t }
}).toSorted((a, b) => distance(p, a.at) - distance(p, b.at))[0]!
/** How far the drawn bark is from the middle of the wood in this direction. */
const barkAt = (mesh: THREE.Mesh, from: Vec3, way: Vec3): number | null =>
  new THREE.Raycaster(new THREE.Vector3(from.x, from.y, from.z), new THREE.Vector3(way.x, way.y, way.z)).intersectObject(mesh)[0]?.distance ?? null

describe('solid wood that lies or stands around', () => {
  it('is drawn as thick as bodies and water find it', () => {
    for (const piece of lying.filter(({ rough }) => !rough)) {
      const mesh = meshOf(piece)
      for (let n = 1; n < piece.nodes.length - 1; n++) {
        const [node, along] = [piece.nodes[n]!, normalize(sub(piece.nodes[n + 1]!, piece.nodes[n - 1]!))]
        const side = normalize(cross(along, Math.abs(along.y) > 0.9 ? vec3(1, 0, 0) : vec3(0, 1, 0)))
        for (const way of [side, scale(side, -1), cross(side, along)]) {
          const bark = barkAt(mesh, node, way)
          expect(bark).not.toBeNull()
          expect(Math.abs(bark! - node.r)).toBeLessThan(0.02 + node.r * 0.06)
        }
      }
    }
  })

  it('does not bury the fungi that sit on it', () => {
    const fungi = fungiOnWood({ ...layout, spots: { ...layout.spots, brackets: [] } })
    let seen = 0
    for (const piece of lying.filter((one) => !known.has(one))) {
      const mesh = meshOf(piece)
      for (const p of fungi) {
        const { at, r } = middleNear(piece, p)
        const out = sub(p, at)
        if (length(out) > r * 1.05 || length(out) < r * 0.6) continue
        const bark = barkAt(mesh, at, normalize(out))
        if (bark === null) continue
        seen++
        expect(bark - length(out)).toBeLessThan(0.035)
      }
    }
    expect(seen).toBeGreaterThan(100)
  })
})
