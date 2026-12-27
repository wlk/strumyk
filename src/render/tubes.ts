import * as THREE from 'three'
import { cross, dot, lerp, normalize, scale, sub, vec3, type Vec3 } from '../core/math'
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
  /** Texture layer of both ends, laid over them once from edge to edge: the rings of sawn wood. */
  readonly ends?: number
}

/** How a corner tells the wood shader that it shows another texture layer than the rest: in the place of its flex. */
export const faceOf = (layer: number): number => -1 - layer

/** Metres of bark covered by one texture tile. */
const TILE = 0.85
/** Radius of the sawn face in the texture `cut_wood`, with its bark, as a share of the tile. */
const SAWN_EDGE = 0.47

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

/** The numbers of a mesh while it grows. */
interface Growing {
  readonly position: number[]
  readonly normal: number[]
  readonly uv: number[]
  readonly twig: number[]
  readonly look: number[]
  readonly index: number[]
}
interface Face {
  readonly node: BranchNode
  /** Away from the wood. */
  readonly out: Vec3
  /** The first corner of the ring that it closes. */
  readonly rim: number
  readonly sides: number
  readonly isFar: boolean
  readonly twig: readonly [number, number, number, number]
  readonly look: Tube['look']
}

/** A flat end with corners of its own, because light and texture break at its edge. */
const addFace = ({ position, normal, uv, twig, look, index }: Growing, { node, out, rim, sides, isFar, twig: ofTwig, look: ofLook }: Face): void => {
  const add = (x: number, y: number, z: number, u: number, v: number): void => {
    position.push(x, y, z)
    normal.push(out.x, out.y, out.z)
    uv.push(u, v)
    twig.push(...ofTwig)
    if (ofLook) look.push(...ofLook)
  }
  const center = position.length / 3
  add(node.x, node.y, node.z, 0.5, 0.5)
  for (let s = 0; s <= sides; s++) {
    const [at, angle] = [(rim + s) * 3, (s / sides) * Math.PI * 2]
    add(position[at]!, position[at + 1]!, position[at + 2]!, 0.5 + SAWN_EDGE * Math.cos(angle), 0.5 + SAWN_EDGE * Math.sin(angle))
  }
  // The rings run the same way at both ends, so one of the faces has to be turned over.
  for (let s = 1; s <= sides; s++) index.push(...(isFar ? [center, center + s, center + s + 1] : [center, center + s + 1, center + s]))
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
    const repeats = Math.max(1, Math.round((2 * Math.PI * nodes[0]!.r) / TILE))
    const [f0, f1] = tube.flex ?? [0, 0]
    const phase = tube.phase ?? 0
    let along = phase * 1.7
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
        const r = node.r * roots * fluted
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
    if (sides > 4) {
      const lastRing = position.length / 3 - ring
      // Close the far end, seen on broken wood.
      const last = nodes.at(-1)!
      const dir = normalize(sub(last, nodes.at(-2)!))
      for (const [node, facing] of [[last, 1], [nodes[0]!, -1]] as const) {
        if (tube.ends !== undefined) {
          const isFar = facing === 1
          addFace({ position, normal, uv, twig, look, index }, {
            node, out: scale(dir, facing), rim: isFar ? lastRing : lastRing - (nodes.length - 1) * ring, sides, isFar,
            twig: [node.r, faceOf(tube.ends), phase, Math.max(0, node.y - tube.nodes[0]!.y)], look: tube.look,
          })
          continue
        }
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
    geometry.setAttribute('aShake', new THREE.Float32BufferAttribute(new Float32Array((position.length / 3) * 4), 4))
  }
  geometry.setIndex(position.length / 3 > 65535 ? new THREE.Uint32BufferAttribute(index, 1) : new THREE.Uint16BufferAttribute(index, 1))
  return geometry
}
