import * as THREE from 'three'
import { add, cross, dot, lerp, normalize, scale, sub, vec3, type Vec3 } from '../core/math'
import { fbm2 } from '../core/noise'
import { swellAt, type Flare } from '../world/treeFoot'
import type { BranchNode } from '../world/treeSkeleton'

export interface Tube {
  readonly nodes: readonly BranchNode[]
  /** Corners around; 2 makes a flat ribbon for thin or distant twigs, which the wood shader turns toward the eye, see `RIBBON`. */
  readonly sides: number
  /** Keep every n-th node. */
  readonly skip?: number
  readonly phase?: number
  readonly flex?: readonly [number, number]
  /** Swelling at the foot of a trunk, with a ridge above every main root. */
  readonly flare?: Flare
  /** Per-vertex look, for meshes that are not instanced: bark layer, wetness, height, moss. */
  readonly look?: readonly [number, number, number, number]
  /** Texture layer of both ends, laid over them once from edge to edge: the rings of sawn wood. */
  readonly ends?: number
  /** Which ends broke off and are splintered instead of flat. Only together with `ends`. */
  readonly broken?: readonly [first: boolean, last: boolean]
  /** Lumps and dents, as a share of the radius. */
  readonly rough?: number
  /** Not wood but a berry. The wood shader gives it a colour of its own, see `FRUIT`. */
  readonly isFruit?: boolean
}

/** How a corner tells the wood shader that it shows another texture layer than the rest: in the place of how freely it moves. */
export const faceOf = (layer: number): number => -1 - layer

/** Steps in which a corner knows how far it gives way. */
const GIVING_STEPS = 32
/** How freely a corner moves, in one number: in the wind (`flex`, below 1) behind the point, and out of somebody's way before it. */
export const freedomOf = (flex: number, gives = 0): number => Math.round(gives * GIVING_STEPS) + Math.min(flex, 0.99)
/** `freedom.x` in the wind, `freedom.y` out of somebody's way, both 0..1. */
export const GLSL_FREEDOM = /* glsl */ `
vec2 freedomOf(float packed_){ float free = max(packed_, 0.0); return vec2(fract(free), floor(free) / ${GIVING_STEPS}.0); }
`

/**
 * A ribbon in one plane would vanish for whoever looks along that plane. So its corners lie on the middle line, and in place of the
 * normal they have the direction of the twig, this long, with a sign for the side: the shader does the rest.
 */
export const RIBBON = 2

/** How a corner tells the wood shader that it belongs to a berry: by a height that is below the foot, metres. Wood never has one. */
export const FRUIT = -1

/** Metres of bark covered by one texture tile. */
export const TILE = 0.85
/** Radius of the sawn face in the texture `cut_wood`, with its bark, as a share of the tile. */
const SAWN_EDGE = 0.47

const withFoot = (nodes: readonly BranchNode[]): readonly BranchNode[] => {
  const [a, b] = [nodes[0]!, nodes[1]!]
  const height = Math.max(0.01, b.y - a.y)
  const at = (y: number): BranchNode => {
    const t = y / height
    return { x: lerp(a.x, b.x, t), y: a.y + y, z: lerp(a.z, b.z, t), r: lerp(a.r, b.r, Math.max(0, t)), gives: lerp(a.gives ?? 0, b.gives ?? 0, Math.max(0, t)) }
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
  const corner = (x: number, y: number, z: number, u: number, v: number): void => {
    position.push(x, y, z)
    normal.push(out.x, out.y, out.z)
    uv.push(u, v)
    twig.push(...ofTwig)
    if (ofLook) look.push(...ofLook)
  }
  const center = position.length / 3
  corner(node.x, node.y, node.z, 0.5, 0.5)
  for (let s = 0; s <= sides; s++) {
    const [at, angle] = [(rim + s) * 3, (s / sides) * Math.PI * 2]
    corner(position[at]!, position[at + 1]!, position[at + 2]!, 0.5 + SAWN_EDGE * Math.cos(angle), 0.5 + SAWN_EDGE * Math.sin(angle))
  }
  // The rings run the same way at both ends, so one of the faces has to be turned over.
  for (let s = 1; s <= sides; s++) index.push(...(isFar ? [center, center + s, center + s + 1] : [center, center + s + 1, center + s]))
}

/**
 * Wood tears along its fibres: from the edge of a broken end splinters stand up, and the middle is hollow. Rings from the bark
 * to the middle: distance from the axis, share of the length of the splinters, and where the light comes from, outward and along.
 */
const TORN = [{ out: 1, up: 0, lit: [1, 0] }, { out: 0.84, up: 1, lit: [0.75, 0.65] }, { out: 0.5, up: 0.35, lit: [-0.55, 0.83] }, { out: 0, up: 0.12, lit: [0, 1] }] as const
/** Length of the splinters, in radii. */
const SPLINTER = [0.1, 0.9] as const
const splinterAt = (s: number, phase: number): number => lerp(...SPLINTER, (0.5 + 0.5 * Math.sin(s * 2.4 + phase * 5.3)) * (0.5 + 0.5 * Math.sin(s * 5.1 + phase * 3.7)) ** 2)

const addTear = ({ position, normal, uv, twig, look, index }: Growing, { node, out, rim, sides, isFar, twig: ofTwig, look: ofLook }: Face): void => {
  const first = position.length / 3
  const middle = vec3(node.x, node.y, node.z)
  for (const ring of TORN) for (let s = 0; s <= sides; s++) {
    const at = (rim + s) * 3
    const away = sub(vec3(position[at]!, position[at + 1]!, position[at + 2]!), middle)
    const up = node.r * (ring.out === 0 ? ring.up : splinterAt(s % sides, ofTwig[2]) * ring.up)
    const place = add(middle, add(scale(away, ring.out), scale(out, up)))
    const lit = normalize(add(scale(normalize(away), ring.lit[0]), scale(out, ring.lit[1])))
    position.push(place.x, place.y, place.z)
    normal.push(lit.x, lit.y, lit.z)
    uv.push(s / sides, (up + node.r * (1 - ring.out)) / TILE)
    twig.push(...ofTwig)
    if (ofLook) look.push(...ofLook)
  }
  for (let r = 1; r < TORN.length; r++) for (let s = 0; s < sides; s++) {
    const [a, b] = [first + (r - 1) * (sides + 1) + s, first + r * (sides + 1) + s]
    index.push(...(isFar ? [a, a + 1, b, a + 1, b + 1, b] : [a, b, a + 1, a + 1, b, b + 1]))
  }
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

/** Clods are at least this rough. Bark has smaller dents, and goes around also the shortest stump. */
const CLOD = 0.08
/** How much the texture of a clod also moves along its axis, or it would be drawn out on the sides. */
const SLANT = 0.6
/**
 * Clods of earth are thicker than long, and round at both ends: bark goes around a trunk, but around a clod the texture would
 * shrink to rays. It is laid across the whole clod instead. Null for everything that is longer.
 */
const acrossClod = ({ nodes, rough }: Tube): ((point: Vec3) => readonly [number, number]) | null => {
  const way = sub(nodes.at(-1)!, nodes[0]!)
  if (!rough || rough < CLOD || Math.hypot(way.x, way.y, way.z) > 2 * Math.max(...nodes.map(({ r }) => r))) return null
  const axis = normalize(way)
  const aside = normalize(cross(axis, Math.abs(axis.y) < 0.9 ? vec3(0, 1, 0) : vec3(0, 0, 1)))
  const up = cross(axis, aside)
  return (point) => {
    const along = dot(point, axis) * SLANT
    return [(dot(point, aside) + along) / TILE, (dot(point, up) + along) / TILE]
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
    const across = acrossClod(tube)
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
        const angle = (s / sides) * Math.PI * 2
        const [c, n] = [Math.cos(angle), Math.sin(angle)]
        const out = vec3(side.x * c + up.x * n, side.y * c + up.y * n, side.z * c + up.z * n)
        const roots = tube.flare ? swellAt(tube.flare, nodes[0]!.r, rise, Math.atan2(out.z, out.x)) : 1
        const fluted = tube.flare ? 1 + 0.05 * Math.cos(angle * 3 + phase + rise * 0.3) + 0.025 * Math.cos(angle * 7 + rise) : 1
        const r = node.r * roots * fluted * (tube.rough ? 1 + tube.rough * lumpAt(angle, i, phase) : 1)
        const at = sides === 2 ? node : vec3(node.x + out.x * r, node.y + out.y * r, node.z + out.z * r)
        const facing = sides === 2 ? scale(dir, s === 0 ? -RIBBON : RIBBON) : out
        position.push(at.x, at.y, at.z)
        normal.push(facing.x, facing.y, facing.z)
        uv.push(...(across?.(at) ?? [(s / sides) * repeats, along / TILE]))
        twig.push(r, freedomOf(lerp(f0, f1, t), node.gives), phase, tube.isFruit ? FRUIT : Math.max(0, rise))
        if (tube.look) look.push(...tube.look)
      }
      if (i === 0) return
      const prev = start - ring
      for (let s = 0; s < ring - 1; s++) {
        index.push(prev + s, prev + s + 1, start + s, prev + s + 1, start + s + 1, start + s)
      }
    })
    // Ribbons keep the direction of the twig there.
    if ((tube.rough || tube.flare) && sides > 2) bendNormals(position, normal, index, first, ring, nodes.length)
    if (sides > 4) {
      const lastRing = position.length / 3 - ring
      // Close the far end, seen on broken wood.
      const last = nodes.at(-1)!
      const dir = normalize(sub(last, nodes.at(-2)!))
      for (const [node, facing] of [[last, 1], [nodes[0]!, -1]] as const) {
        if (tube.ends !== undefined) {
          const isFar = facing === 1
          const close = tube.broken?.[isFar ? 1 : 0] ? addTear : addFace
          close({ position, normal, uv, twig, look, index }, {
            node, out: scale(dir, facing), rim: isFar ? lastRing : lastRing - (nodes.length - 1) * ring, sides, isFar,
            twig: [node.r, faceOf(tube.ends), phase, Math.max(0, node.y - tube.nodes[0]!.y)], look: tube.look,
          })
          continue
        }
        const center = position.length / 3
        const rim = facing === 1 ? center - ring : center - 1 - (nodes.length * ring)
        position.push(node.x, node.y, node.z)
        normal.push(dir.x * facing, dir.y * facing, dir.z * facing)
        uv.push(...(across?.(node) ?? [0.5, along / TILE]))
        twig.push(node.r, freedomOf(facing === 1 ? f1 : f0, node.gives), phase, Math.max(0, node.y - tube.nodes[0]!.y))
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
