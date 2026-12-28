import { describe, expect, it } from 'vitest'
import { cross, dot, sub, vec3, type Vec3 } from '../src/core/math'
import { layerIndex } from '../src/render/textures'
import { buildTubes, faceOf, RIBBON, type Tube } from '../src/render/tubes'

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

describe('broken wood', () => {
  const geometry = buildTubes([{ nodes, sides: 12, ends: LAYER, broken: [true, true], phase: 0.7 }])
  const [position, twig, normal, index] = [geometry.getAttribute('position'), geometry.getAttribute('aTwig'), geometry.getAttribute('normal'), geometry.getIndex()!]
  const at = (v: number): Vec3 => vec3(position.getX(v), position.getY(v), position.getZ(v))
  const torn = Array.from({ length: position.count }, (_, v) => v).filter((v) => twig.getY(v) === faceOf(LAYER))

  it('has splinters of different length that stand out from both ends', () => {
    for (const end of [-1, 1]) {
      const out = torn.map((v) => at(v).x * end - 1).filter((x) => x > -0.5)
      expect(Math.max(...out)).toBeGreaterThan(0.04)
      expect(Math.max(...out)).toBeLessThan(0.1)
      expect(new Set(out.map((x) => x.toFixed(3))).size).toBeGreaterThan(8)
    }
  })

  it('turns its faces to the side the light comes from', () => {
    for (let n = 0; n < index.count; n += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => index.getX(n + k)) as [number, number, number]
      if (!torn.includes(a)) continue
      const face = cross(sub(at(b), at(a)), sub(at(c), at(a)))
      if (Math.hypot(face.x, face.y, face.z) < 1e-6) continue
      const lit = [a, b, c].reduce((sum, v) => sum + dot(face, vec3(normal.getX(v), normal.getY(v), normal.getZ(v))), 0)
      expect(lit).toBeGreaterThan(0)
    }
  })
})

describe('the foot of a trunk', () => {
  const trunk = Array.from({ length: 6 }, (_, i) => ({ x: 0, y: i * 1.2, z: 0, r: 0.25 - i * 0.01 }))
  const geometry = buildTubes([{ nodes: trunk, sides: 24, flare: { much: 1, ridges: [{ angle: 0.5, size: 1 }, { angle: 2.6, size: 0.8 }] } }])
  const position = geometry.getAttribute('position')
  /** Thickest place at this height that looks into this direction. */
  const reach = (low: number, high: number, angle: number): number => Math.max(...Array.from({ length: position.count }, (_, v) => {
    const [x, y, z] = [position.getX(v), position.getY(v), position.getZ(v)]
    return y > low && y < high && Math.cos(Math.atan2(z, x) - angle) > 0.9 ? Math.hypot(x, z) : 0
  }))

  it('has a ridge above each root that fades into the trunk', () => {
    for (const angle of [0.5, 2.6]) {
      expect(reach(0, 0.05, angle)).toBeGreaterThan(reach(0, 0.05, 4.8) * 1.25)
      expect(reach(0, 0.05, angle)).toBeGreaterThan(0.25 * 1.6)
      expect(reach(1.1, 1.3, angle)).toBeLessThan(0.25 * 1.15)
    }
  })
})

describe('the thinnest trunks in the distance', () => {
  it('stay ribbons that turn to the eye, although they swell at the foot', () => {
    const pole = Array.from({ length: 6 }, (_, i) => ({ x: 0, y: i * 1.2, z: 0, r: 0.05 - i * 0.005 }))
    const normal = buildTubes([{ nodes: pole, sides: 2, flare: { much: 0.5, ridges: [] } }]).getAttribute('normal')
    for (let v = 0; v < normal.count; v++) expect(Math.hypot(normal.getX(v), normal.getY(v), normal.getZ(v))).toBeCloseTo(RIBBON, 4)
  })
})

describe('berries', () => {
  const heights = (tube: Tube): readonly number[] => {
    const twig = buildTubes([tube]).getAttribute('aTwig')
    return Array.from({ length: twig.count }, (_, n) => twig.getW(n))
  }
  const berry: Tube = { nodes: [0, 1, 2].map((n) => ({ x: 0.3, y: 1.2 - n * 0.005, z: 0, r: 0.004 })), sides: 2, isFruit: true }

  it('are told from wood by a height below the foot', () => {
    for (const height of heights(berry)) expect(height).toBeLessThan(0)
  })

  it('are never taken for wood that lies far down the stream', () => {
    // A stump, which is thicker than long: its texture goes by the place in the world.
    const stump: Tube = { nodes: [{ x: 420, y: 3, z: 8, r: 0.3 }, { x: 420, y: 3.35, z: 8, r: 0.26 }], sides: 12, rough: 0.09, ends: 1 }
    for (const height of heights(stump)) expect(height).toBeGreaterThanOrEqual(0)
    for (const height of heights({ ...berry, isFruit: false })) expect(height).toBeGreaterThanOrEqual(0)
  })
})
