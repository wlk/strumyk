import { vec3, type Vec3 } from '../core/math'
import type { CapsuleSegment } from '../sim/rasterize'
import type { BranchNode } from './treeSkeleton'

/** Something compact, described by its surface: a rock, a fungus, a cushion of moss. In its own space, before the per-item scale. */
export interface RockShape {
  readonly kind: 'rock'
  /** Distance from the centre to the surface in a unit direction. */
  readonly surface: (direction: Vec3) => number
  /** Half extents, used as an ellipsoid by the water. */
  readonly radii: Vec3
}
export interface WoodShape {
  readonly kind: 'stick' | 'branch' | 'log' | 'shovel' | 'bark'
  /** Drawn limbs, main one first. For bark: strips along the grain, from one edge to the other. */
  readonly limbs: readonly (readonly BranchNode[])[]
  /** The thicker part, used for collisions and for water. */
  readonly capsules: readonly CapsuleSegment[]
  /** What a palm feels of wood that is too wide for a fist. */
  readonly hull?: RockShape
}
export type ItemShape = RockShape | WoodShape

/** A thing that hands hold like a stone, by its surface. Null for wood that a fist closes around. */
export const lumpOf = (shape: ItemShape): RockShape | null => (shape.kind === 'rock' ? shape : shape.hull ?? null)

/** Evenly spread unit directions. */
export const sphereDirections = (count: number): readonly Vec3[] =>
  Array.from({ length: count }, (_, i) => {
    const y = 1 - (2 * (i + 0.5)) / count
    const r = Math.sqrt(1 - y * y)
    const a = i * 2.399963
    return vec3(Math.cos(a) * r, y, Math.sin(a) * r)
  })

/** A stone is as angular as this for whatever it touches. */
const CORNERS = sphereDirections(48)
export const hullCorners = ({ surface }: RockShape, size: number): readonly Vec3[] =>
  CORNERS.map((d) => { const r = surface(d) * size; return vec3(d.x * r, d.y * r, d.z * r) })

/** The surface together with the size that it turns out to have. */
export const measured = (surface: RockShape['surface']): RockShape => {
  const points = sphereDirections(120).map((d) => ({ d, r: surface(d) }))
  const extent = (axis: 'x' | 'y' | 'z') => Math.max(...points.map(({ d, r }) => Math.abs(d[axis]) * r)) * 0.96
  return { kind: 'rock', surface, radii: vec3(extent('x'), extent('y'), extent('z')) }
}

/** An ellipsoid, by its half axes. */
export const roundness = (d: Vec3, radii: Vec3): number => 1 / Math.hypot(d.x / radii.x, d.y / radii.y, d.z / radii.z)
