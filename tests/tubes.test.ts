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

describe('clods of earth', () => {
  /** Thicker than long, and round at both ends. */
  const clod = [[-0.5, 0.35], [-0.35, 0.7], [0, 0.85], [0.35, 0.7], [0.5, 0.35]].map(([x, r]) => ({ x: x!, y: 0, z: 0, r: r! }))
  const stretch = (tube: Parameters<typeof buildTubes>[0][number]): readonly number[] => {
    const geometry = buildTubes([tube])
    const [position, uv, index] = [geometry.getAttribute('position'), geometry.getAttribute('uv'), geometry.getIndex()!]
    // Area on the texture for each square metre of the surface.
    return Array.from({ length: index.count / 3 }, (_, n) => {
      const [a, b, c] = [0, 1, 2].map((k) => index.getX(n * 3 + k)) as [number, number, number]
      const at = (v: number): Vec3 => vec3(position.getX(v), position.getY(v), position.getZ(v))
      const [p, q] = [b, c].map((v) => [uv.getX(v) - uv.getX(a), uv.getY(v) - uv.getY(a)] as const) as [readonly [number, number], readonly [number, number]]
      const area = cross(sub(at(b), at(a)), sub(at(c), at(a)))
      return Math.abs(p[0] * q[1] - p[1] * q[0]) / Math.hypot(area.x, area.y, area.z)
    })
  }

  it('have the same texture all over, without rays toward the ends', () => {
    const rates = stretch({ nodes: clod, sides: 26, rough: 0.2, phase: 1.3 })
    const usual = 1 / 0.85 ** 2
    expect(rates.filter((rate) => rate > usual * 0.3 && rate < usual * 1.6).length / rates.length).toBeGreaterThan(0.85)
  })

  it('but the texture goes around a stump, which is longer than thick', () => {
    const stump = Array.from({ length: 5 }, (_, i) => ({ x: 0, y: i * 0.2, z: 0, r: 0.3 }))
    const geometry = buildTubes([{ nodes: stump, sides: 26, rough: 0.14 }])
    const uv = geometry.getAttribute('uv')
    expect(uv.getX(0)).toBe(0)
    expect(uv.getX(26) % 1).toBe(0)
  })
})
