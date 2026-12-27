import * as THREE from 'three'
import { add, cross, normalize, scale, sub, vec3, type Vec3 } from '../core/math'
import type { RockShape, WoodShape } from '../world/shapes'
import { layerIndex } from './textures'
import { faceOf } from './tubes'

/** Metres of bark that one tile covers on a slab: finer than on a trunk, because it is seen from close by. */
const BARK_TILE = 0.5
/** A cushion of moss is as wide as this many tiles. */
const MOSS_TILES = 2.2
/** Corners around and from top to bottom of a fungus or a cushion of moss. */
const LUMP = { around: 28, down: 18 } as const

class Mesh {
  private readonly position: number[] = []
  private readonly uv: number[] = []
  /** As in `buildTubes`: radius, face, phase, height. */
  private readonly twig: number[] = []
  private readonly index: number[] = []

  /** Returns the number of the new corner. */
  corner(at: Vec3, u: number, v: number, radius: number, face = 0): number {
    this.position.push(at.x, at.y, at.z)
    this.uv.push(u, v)
    this.twig.push(radius, face, 0, 0)
    return this.position.length / 3 - 1
  }

  quad(a: number, b: number, c: number, d: number): void { this.index.push(a, b, c, c, b, d) }

  build(): THREE.BufferGeometry {
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3))
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2))
    geometry.setAttribute('aTwig', new THREE.Float32BufferAttribute(this.twig, 4))
    geometry.setIndex(this.index)
    geometry.computeVertexNormals()
    return geometry
  }
}

/** Thick enough for the wood shader to show bark instead of a smooth twig, metres. */
const BROAD = 0.05

/** A slab of bark: outside bark, inside and along its edges the wood it grew on. */
export const barkGeometry = ({ limbs }: WoodShape): THREE.BufferGeometry => {
  const mesh = new Mesh()
  const inside = faceOf(layerIndex('wood_weathered'))
  const at = (s: number, n: number): Vec3 & { readonly r: number } => {
    const strip = limbs[Math.min(limbs.length - 1, Math.max(0, s))]!
    return strip[Math.min(strip.length - 1, Math.max(0, n))]!
  }
  const outward = (s: number, n: number): Vec3 => normalize(cross(sub(at(s + 1, n), at(s - 1, n)), sub(at(s, n + 1), at(s, n - 1))))
  const points = limbs[0]!.length
  const sheet = (side: 1 | -1, face: number): readonly (readonly number[])[] => limbs.map((strip, s) => strip.map((node, n) =>
    mesh.corner(add(node, scale(outward(s, n), side * node.r)), node.z / BARK_TILE, node.x / BARK_TILE, BROAD, face)))
  const fill = (corners: readonly (readonly number[])[], flip: boolean): void => {
    for (let s = 0; s + 1 < corners.length; s++) for (let n = 0; n + 1 < corners[s]!.length; n++) {
      const [a, b, c, d] = [corners[s]![n]!, corners[s + 1]![n]!, corners[s]![n + 1]!, corners[s + 1]![n + 1]!]
      if (flip) mesh.quad(a, c, b, d)
      else mesh.quad(a, b, c, d)
    }
  }
  fill(sheet(1, 0), false)
  fill(sheet(-1, inside), true)
  // Around the edge, with corners of its own: the light breaks there.
  const last = limbs.length - 1
  const rim = [
    ...limbs.map((_, s) => [s, 0] as const), ...Array.from({ length: points }, (_, n) => [last, n] as const),
    ...limbs.map((_, s) => [last - s, points - 1] as const), ...Array.from({ length: points }, (_, n) => [0, points - 1 - n] as const),
  ]
  fill(rim.map(([s, n], i) => ([1, -1] as const).map((side) => {
    const node = at(s, n)
    return mesh.corner(add(node, scale(outward(s, n), side * node.r)), (i * 0.03) / BARK_TILE, (side * node.r) / BARK_TILE, BROAD, inside)
  })), true)
  return mesh.build()
}

/** One light over the seam where the texture begins and ends. */
const closeSeam = (geometry: THREE.BufferGeometry, around: number): THREE.BufferGeometry => {
  const normal = geometry.getAttribute('normal')
  const [a, b] = [new THREE.Vector3(), new THREE.Vector3()]
  for (let first = 0; first < normal.count; first += around + 1) {
    a.fromBufferAttribute(normal, first).add(b.fromBufferAttribute(normal, first + around)).normalize()
    normal.setXYZ(first, a.x, a.y, a.z)
    normal.setXYZ(first + around, a.x, a.y, a.z)
  }
  return geometry
}

/** Something compact with a texture of its own. `wrap` says where on it a direction is, `t` from 0 at the top to 1 below. */
const lumpGeometry = (shape: RockShape, wrap: (s: number, t: number, at: Vec3) => readonly [u: number, v: number]): THREE.BufferGeometry => {
  const mesh = new Mesh()
  const { around, down } = LUMP
  const rows = Array.from({ length: down + 1 }, (_, i) => Array.from({ length: around + 1 }, (__, k) => {
    const [t, s] = [i / down, k / around]
    // It begins at the back, where a fungus sat on the trunk.
    const angle = (s + 0.5) * Math.PI * 2
    const ring = Math.sin(t * Math.PI)
    const d = vec3(Math.cos(angle) * ring, Math.cos(t * Math.PI), Math.sin(angle) * ring)
    const at = scale(d, shape.surface(d))
    return mesh.corner(at, ...wrap(s, t, at), BROAD)
  }))
  for (let i = 0; i < down; i++) for (let k = 0; k < around; k++) mesh.quad(rows[i]![k]!, rows[i]![k + 1]!, rows[i + 1]![k]!, rows[i + 1]![k + 1]!)
  return closeSeam(mesh.build(), around)
}

/** Up to here, as a share of the way from the top to the bottom, one sees the upper side of a bracket. */
const RIM = 0.56
/** Where the pores begin in the texture `fungus`: BRACKET_TOP in tools/build_textures.py. */
const PORES = 0.7

export const fungusGeometry = (shape: RockShape): THREE.BufferGeometry =>
  lumpGeometry(shape, (s, t) => [s, t < RIM ? (t / RIM) * PORES : PORES + ((t - RIM) / (1 - RIM)) * (0.98 - PORES)])

export const mossGeometry = (shape: RockShape): THREE.BufferGeometry => {
  const tiles = MOSS_TILES / (shape.radii.x * 2)
  return lumpGeometry(shape, (_, __, { x, y, z }) => [(x + y * 0.5) * tiles * 0.5, (z + y * 0.5) * tiles * 0.5])
}
