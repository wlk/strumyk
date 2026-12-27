import { describe, expect, it } from 'vitest'
import { cross, dot, sub, vec3, type Vec3 } from '../src/core/math'
import { layerIndex } from '../src/render/textures'
import { buildTubes, faceOf } from '../src/render/tubes'

const LAYER = layerIndex('cut_wood')
const nodes = [{ x: -1, y: 0, z: 0, r: 0.1 }, { x: 0, y: 0, z: 0.02, r: 0.1 }, { x: 1, y: 0, z: 0, r: 0.08 }]

describe('sawn wood', () => {
  const geometry = buildTubes([{ nodes, sides: 8, ends: LAYER }])
  const [position, twig, uv, index] = [geometry.getAttribute('position'), geometry.getAttribute('aTwig'), geometry.getAttribute('uv'), geometry.getIndex()!]
  const at = (v: number): Vec3 => vec3(position.getX(v), position.getY(v), position.getZ(v))
  const triangles = Array.from({ length: index.count / 3 }, (_, n) => [0, 1, 2].map((k) => index.getX(n * 3 + k)))
  const faces = triangles.filter((corners) => corners.every((v) => twig.getY(v) === faceOf(LAYER)))

  it('shows a face at both ends, and bark everywhere else', () => {
    expect(faces).toHaveLength(16)
    expect(triangles.filter((corners) => corners.some((v) => twig.getY(v) < 0))).toHaveLength(16)
  })

  it('turns both faces outward', () => {
    for (const corners of faces) {
      const [a, b, c] = corners.map(at) as [Vec3, Vec3, Vec3]
      expect(dot(cross(sub(b, a), sub(c, a)), vec3(Math.sign(a.x), 0, 0))).toBeGreaterThan(0)
    }
  })

  it('has the heart of the rings in its middle', () => {
    const hearts = Array.from({ length: position.count }, (_, v) => v).filter((v) => twig.getY(v) < 0 && uv.getX(v) === 0.5 && uv.getY(v) === 0.5)
    expect(hearts.map((v) => Math.abs(at(v).x))).toEqual([1, 1])
  })
})
