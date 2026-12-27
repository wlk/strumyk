import * as THREE from 'three'
import { cross, dot, lerp, normalize, scale, sub, vec3, type Vec3 } from '../core/math'
import { fbm2 } from '../core/noise'
import type { BranchNode } from '../world/treeSkeleton'

export interface Tube {
  readonly nodes: readonly BranchNode[]
  /** Corners around; 2 makes a flat ribbon for distant twigs. */
  readonly sides: number
  /** Keep every n-th node. */
  readonly skip?: number
  readonly phase?: number
  readonly flex?: readonly [number, number]
  /** Swelling at the foot of a trunk. */
  readonly flare?: number
  /** Per-vertex look, for meshes that are not instanced: bark layer, wetness, height, moss. */
  readonly look?: readonly [number, number, number, number]
  /** Lumps and dents, as a share of the radius. */
  readonly rough?: number
}

/** Metres of bark covered by one texture tile. */
const TILE = 0.85

const withFoot = (nodes: readonly BranchNode[]): readonly BranchNode[] => {
  const [a, b] = [nodes[0]!, nodes[1]!]
  const height = Math.max(0.01, b.y - a.y)
  const at = (y: number): BranchNode => {
    const t = y / height
    return { x: lerp(a.x, b.x, t), y: a.y + y, z: lerp(a.z, b.z, t), r: lerp(a.r, b.r, Math.max(0, t)) }
  }
  const foot = [-0.55, -0.12, 0.02, 0.12, 0.26, 0.48, 0.8].filter((y) => y < height * 0.9).map(at)
  return [...foot, ...nodes.slice(1)]
}

/** Lumps per radius around, and per node along. */
const LUMPS = { around: 1.5, along: 0.45 } as const
/** Goes once around without a seam. */
const lumpAt = (angle: number, i: number, phase: number): number => 2 * fbm2(Math.cos(angle) * LUMPS.around + phase * 3.1, Math.sin(angle) * LUMPS.around + i * LUMPS.along, 4)

/** Light follows the lumps: the mean of the faces around each corner. Rings begin and end at the same place. */
const bendNormals = (position: readonly number[], normal: number[], index: readonly number[], first: { readonly vertex: number; readonly index: number }, ring: number, rings: number): void => {
  const at = (v: number): Vec3 => vec3(position[v * 3]!, position[v * 3 + 1]!, position[v * 3 + 2]!)
  const sums = new Float64Array(ring * rings * 3)
  const twin = (v: number): number => ((v - first.vertex) % ring === ring - 1 ? v - ring + 1 : v)
  for (let i = first.index; i < index.length; i += 3) {
    const [a, b, c] = [index[i]!, index[i + 1]!, index[i + 2]!]
    const face = cross(sub(at(b), at(a)), sub(at(c), at(a)))
    for (const v of [a, b, c]) {
      const n = (twin(v) - first.vertex) * 3
      sums[n] = sums[n]! + face.x
      sums[n + 1] = sums[n + 1]! + face.y
      sums[n + 2] = sums[n + 2]! + face.z
    }
  }
  for (let v = first.vertex; v < first.vertex + ring * rings; v++) {
    const n = (twin(v) - first.vertex) * 3
    const { x, y, z } = normalize(vec3(sums[n]!, sums[n + 1]!, sums[n + 2]!))
    normal[v * 3] = x
    normal[v * 3 + 1] = y
    normal[v * 3 + 2] = z
  }
}

/** Build one geometry out of many tapered tubes. */
export const buildTubes = (tubes: readonly Tube[]): THREE.BufferGeometry => {
  const position: number[] = []
  const normal: number[] = []
  const uv: number[] = []
  const twig: number[] = []
  const look: number[] = []
  const index: number[] = []
  for (const tube of tubes) {
    const every = tube.skip ?? 1
    const thinned = tube.nodes.filter((_, i) => i % every === 0 || i === tube.nodes.length - 1)
    const nodes = tube.flare ? withFoot(thinned) : thinned
    const sides = tube.sides
    const ring = sides === 2 ? 2 : sides + 1
    const repeats = Math.max(1, Math.round((2 * Math.PI * Math.max(...nodes.map(({ r }) => r))) / TILE))
    const [f0, f1] = tube.flex ?? [0, 0]
    const phase = tube.phase ?? 0
    let along = phase * 1.7
    const first = { vertex: position.length / 3, index: index.length }
    let side: Vec3 = vec3(1, 0, 0)
    nodes.forEach((node, i) => {
      const dir = normalize(sub(nodes[Math.min(i + 1, nodes.length - 1)]!, nodes[Math.max(i - 1, 0)]!))
      // Carry the frame along the branch so the tube does not twist.
      const flat = sub(side, scale(dir, dot(side, dir)))
      side = normalize(Math.hypot(flat.x, flat.y, flat.z) > 0.05 ? flat : cross(dir, Math.abs(dir.y) < 0.9 ? vec3(0, 1, 0) : vec3(0, 0, 1)))
      const up = cross(dir, side)
      if (i > 0) along += Math.hypot(node.x - nodes[i - 1]!.x, node.y - nodes[i - 1]!.y, node.z - nodes[i - 1]!.z)
      const start = position.length / 3
      const t = i / (nodes.length - 1)
      const rise = node.y - tube.nodes[0]!.y
      for (let s = 0; s < ring; s++) {
        const angle = (s / sides) * Math.PI * 2 + (sides === 2 ? phase * 5 : 0)
        const [c, n] = [Math.cos(angle), Math.sin(angle)]
        const out = vec3(side.x * c + up.x * n, side.y * c + up.y * n, side.z * c + up.z * n)
        const roots = tube.flare ? 1 + tube.flare * 1.25 * Math.exp(-Math.max(0, rise + 0.1) / 0.24) * (0.42 + 0.58 * Math.cos(angle * 5 + phase) ** 2) : 1
        const fluted = tube.flare ? 1 + 0.05 * Math.cos(angle * 3 + phase + rise * 0.3) + 0.025 * Math.cos(angle * 7 + rise) : 1
        const r = node.r * roots * fluted * (tube.rough ? 1 + tube.rough * lumpAt(angle, i, phase) : 1)
        position.push(node.x + out.x * r, node.y + out.y * r, node.z + out.z * r)
        normal.push(out.x, out.y, out.z)
        uv.push((s / sides) * repeats, along / TILE)
        twig.push(r, lerp(f0, f1, t), phase, Math.max(0, rise))
        if (tube.look) look.push(...tube.look)
      }
      if (i === 0) return
      const prev = start - ring
      for (let s = 0; s < ring - 1; s++) {
        index.push(prev + s, prev + s + 1, start + s, prev + s + 1, start + s + 1, start + s)
      }
    })
    if (tube.rough) bendNormals(position, normal, index, first, ring, nodes.length)
    if (sides > 4) {
      // Close the far end, seen on broken wood.
      const last = nodes.at(-1)!
      const dir = normalize(sub(last, nodes.at(-2)!))
      for (const [node, facing] of [[last, 1], [nodes[0]!, -1]] as const) {
        const center = position.length / 3
        const rim = facing === 1 ? center - ring : center - 1 - (nodes.length * ring)
        position.push(node.x, node.y, node.z)
        normal.push(dir.x * facing, dir.y * facing, dir.z * facing)
        uv.push(0.5, along / TILE)
        twig.push(node.r, facing === 1 ? f1 : f0, phase, Math.max(0, node.y - tube.nodes[0]!.y))
        if (tube.look) look.push(...tube.look)
        for (let s = 0; s < ring - 1; s++) index.push(...(facing === 1 ? [center, rim + s, rim + s + 1] : [center, rim + s + 1, rim + s]))
      }
    }
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3))
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  geometry.setAttribute('aTwig', new THREE.Float32BufferAttribute(twig, 4))
  if (look.length > 0) {
    geometry.setAttribute('aLook', new THREE.Float32BufferAttribute(look, 4))
    // A negative load: snow settles on them like on the ground, see the shader.
    geometry.setAttribute('aShake', new THREE.Float32BufferAttribute(Float32Array.from({ length: (position.length / 3) * 4 }, (_, i) => (i % 4 === 3 ? -1 : 0)), 4))
  }
  geometry.setIndex(position.length / 3 > 65535 ? new THREE.Uint32BufferAttribute(index, 1) : new THREE.Uint16BufferAttribute(index, 1))
  return geometry
}
