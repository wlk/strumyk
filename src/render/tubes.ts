import type * as THREE from 'three'
import { cross, distance, dot, lerp, normalize, scale, sub, vec3, type Vec3 } from '../core/math'
import { swellAt, type Flare } from '../world/treeFoot'
import type { BranchNode } from '../world/treeSkeleton'
import { atRest, geometryOf } from './geometry'
import { acrossClod, bendNormals, lumpAt, TILE, type Across } from './tubeBark'
import { phaseOf, WOOD } from './treeDetail'
import { addCap, addCorner, addFace, addTear, type End, type Growing } from './tubeEnds'

export interface Tube {
  readonly nodes: readonly BranchNode[]
  /** Corners around; 2 makes a flat ribbon for thin or distant twigs, which the wood shader turns toward the eye, see `RIBBON`. */
  readonly sides: number
  /** Keep every n-th node. */
  readonly skip?: number
  readonly phase?: number
  /** How soon it goes where its tree is far away, see `WOOD`. */
  readonly matters?: number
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

/** The directions of the corners of a ring with so many sides: cosine and sine, once around and back at the first one. */
const circles = new Map<number, Float64Array>()
const circleOf = (sides: number): Float64Array => {
  const known = circles.get(sides)
  if (known) return known
  const circle = Float64Array.from({ length: (sides + 1) * 2 }, (_, i) => (i % 2 === 0 ? Math.cos : Math.sin)(((i >> 1) / sides) * Math.PI * 2))
  circles.set(sides, circle)
  return circle
}

/** What all corners of a tube have in common. */
interface Course {
  readonly tube: Tube
  readonly nodes: readonly BranchNode[]
  /** Corners of a ring. The last one lies on the first one: there the texture begins again. */
  readonly ring: number
  /** How often the texture goes around. */
  readonly repeats: number
  readonly across: Across | null
  readonly phase: number
  /** The phase as corners have it. */
  readonly coded: number
  readonly flex: readonly [number, number]
}
const courseOf = (tube: Tube): Course => {
  const { sides, skip = 1, phase = 0, flex = [0, 0], matters = WOOD.always } = tube
  const thinned = tube.nodes.filter((_, i) => i % skip === 0 || i === tube.nodes.length - 1)
  const nodes = tube.flare ? withFoot(thinned) : thinned
  const widest = Math.max(...nodes.map(({ r }) => r))
  return { tube, nodes, ring: sides === 2 ? 2 : sides + 1, repeats: Math.max(1, Math.round((2 * Math.PI * widest) / TILE)), across: acrossClod(tube.nodes, tube.rough), phase, coded: phaseOf(phase, matters), flex }
}

/** Across the branch in the direction `dir`, as close as possible to what it was at the last ring, so that the tube does not twist. */
const sideOf = (before: Vec3, dir: Vec3): Vec3 => {
  const flat = sub(before, scale(dir, dot(before, dir)))
  return normalize(Math.hypot(flat.x, flat.y, flat.z) > 0.05 ? flat : cross(dir, Math.abs(dir.y) < 0.9 ? vec3(0, 1, 0) : vec3(0, 0, 1)))
}

/** With roots, flutes and lumps. `rise`: how high above the foot, `out`: from the middle to the corner. */
const radiusAt = ({ tube: { flare, rough, sides }, nodes, phase }: Course, i: number, s: number, rise: number, out: Vec3): number => {
  const { r } = nodes[i]!
  if (!flare && !rough) return r
  const angle = (s / sides) * Math.PI * 2
  const roots = flare ? swellAt(flare, nodes[0]!.r, rise, Math.atan2(out.z, out.x)) : 1
  const fluted = flare ? 1 + 0.05 * Math.cos(angle * 3 + phase + rise * 0.3) + 0.025 * Math.cos(angle * 7 + rise) : 1
  return r * roots * fluted * (rough ? 1 + rough * lumpAt(angle, i, phase) : 1)
}

/** Ring after ring from the foot to the tip. Returns how far the texture has come. */
const addRings = (mesh: Growing, course: Course): number => {
  const { tube: { sides, nodes: [foot], isFruit }, nodes, ring, repeats, across, phase, coded, flex: [f0, f1] } = course
  const circle = circleOf(sides)
  const { index } = mesh
  let along = phase * 1.7
  let side = vec3(1, 0, 0)
  nodes.forEach((node, i) => {
    const before = nodes[Math.max(i - 1, 0)]!
    const dir = normalize(sub(nodes[Math.min(i + 1, nodes.length - 1)]!, before))
    side = sideOf(side, dir)
    const up = cross(dir, side)
    along += distance(node, before)
    const rise = node.y - foot!.y
    const freedom = freedomOf(lerp(f0, f1, i / (nodes.length - 1)), node.gives)
    const height = isFruit ? FRUIT : Math.max(0, rise)
    const start = mesh.position.length / 3
    for (let s = 0; s < ring; s++) {
      const [c, n] = [circle[s * 2]!, circle[s * 2 + 1]!]
      const out = vec3(side.x * c + up.x * n, side.y * c + up.y * n, side.z * c + up.z * n)
      const r = radiusAt(course, i, s, rise, out)
      const at = sides === 2 ? node : vec3(node.x + out.x * r, node.y + out.y * r, node.z + out.z * r)
      const facing = sides === 2 ? scale(dir, s === 0 ? -RIBBON : RIBBON) : out
      const [u, v] = across?.(at) ?? [(s / sides) * repeats, along / TILE]
      addCorner(mesh, at, facing, u, v, [r, freedom, coded, height])
    }
    if (i === 0) return
    for (let a = start - ring, b = start; b < start + ring - 1; a++, b++) index.push(a, a + 1, b, a + 1, b + 1, b)
  })
  return along
}

/** Both ends of a tube whose first ring begins at the corner `first`. */
const addEnds = (mesh: Growing, { tube, nodes, ring, across, coded, flex }: Course, first: number, along: number): void => {
  const [begin, last] = [nodes[0]!, nodes.at(-1)!]
  const dir = normalize(sub(last, nodes.at(-2)!))
  for (const isFar of [true, false]) {
    const node = isFar ? last : begin
    const freedom = tube.ends === undefined ? freedomOf(flex[isFar ? 1 : 0], node.gives) : faceOf(tube.ends)
    const end: End = {
      node, isFar, sides: tube.sides, out: scale(dir, isFar ? 1 : -1), rim: first + (isFar ? (nodes.length - 1) * ring : 0),
      twig: [node.r, freedom, coded, Math.max(0, node.y - tube.nodes[0]!.y)],
    }
    if (tube.ends === undefined) addCap(mesh, end, ...(across?.(node) ?? [0.5, along / TILE] as const))
    else if (tube.broken?.[isFar ? 1 : 0]) addTear(mesh, end)
    else addFace(mesh, end)
  }
}

const addTube = (mesh: Growing, tube: Tube): void => {
  const course = courseOf(tube)
  const first = { corner: mesh.position.length / 3, index: mesh.index.length, ring: course.ring, rings: course.nodes.length }
  const along = addRings(mesh, course)
  // Ribbons keep the direction of the twig there.
  if ((tube.rough || tube.flare) && tube.sides > 2) bendNormals(mesh, first)
  if (tube.sides > 4) addEnds(mesh, course, first.corner, along)
  if (tube.look) for (let n = first.corner; n < mesh.position.length / 3; n++) mesh.look.push(...tube.look)
}

/** Build one geometry out of many tapered tubes. */
export const buildTubes = (tubes: readonly Tube[]): THREE.BufferGeometry => {
  const mesh: Growing = { position: [], normal: [], uv: [], twig: [], look: [], index: [] }
  for (const tube of tubes) addTube(mesh, tube)
  const { position, normal, uv, twig, look, index } = mesh
  return geometryOf({
    position: [position, 3], normal: [normal, 3], uv: [uv, 2], aTwig: [twig, 4],
    ...(look.length > 0 && { aLook: [look, 4], aShake: [atRest(position.length / 3), 4] }),
  }, index)
}
