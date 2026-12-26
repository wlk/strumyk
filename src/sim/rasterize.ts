import { clamp01, lerp, rotate, type Quat, type Vec3 } from '../core/math'
import type { AddBlockage } from './blockage'

export interface CapsuleSegment { readonly a: Vec3; readonly b: Vec3; readonly radius: number }
export type Solid =
  | { readonly kind: 'ellipsoid'; readonly center: Vec3; readonly rotation: Quat; readonly radii: Vec3; readonly solidity: number }
  | { readonly kind: 'capsules'; readonly segments: readonly CapsuleSegment[]; readonly solidity: number }

export interface BedGrid {
  readonly minX: number
  readonly minZ: number
  readonly cell: number
  readonly nx: number
  readonly nz: number
  readonly bed: Float32Array
}

/** Rocks settle into sand and leaves pack around them, so they seal slightly beyond their shape. */
const ROCK_MARGIN = 0.04
/** Wood thinner than a cell still blocks the whole cell sideways. */
const MIN_REACH = 0.055
/** Objects this close to the bed count as lying on it. */
const SETTLE_GAP = 0.035
const SAMPLES = [0.25, 0.75] as const

type Interval = readonly [bottom: number, top: number]

const ellipsoidInterval = (solid: Extract<Solid, { kind: 'ellipsoid' }>, x: number, z: number): Interval | null => {
  // Solve |R^-1 (p - c) / radii| = 1 along the vertical line through (x, z).
  const inverse: Quat = { x: -solid.rotation.x, y: -solid.rotation.y, z: -solid.rotation.z, w: solid.rotation.w }
  const o = rotate(inverse, { x: x - solid.center.x, y: 0, z: z - solid.center.z })
  const d = rotate(inverse, { x: 0, y: 1, z: 0 })
  const r = solid.radii
  const [rx, ry, rz] = [r.x + ROCK_MARGIN, r.y, r.z + ROCK_MARGIN]
  const a = (d.x / rx) ** 2 + (d.y / ry) ** 2 + (d.z / rz) ** 2
  const b = (o.x * d.x) / rx ** 2 + (o.y * d.y) / ry ** 2 + (o.z * d.z) / rz ** 2
  const c = (o.x / rx) ** 2 + (o.y / ry) ** 2 + (o.z / rz) ** 2 - 1
  const disc = b * b - a * c
  if (disc <= 0) return null
  const root = Math.sqrt(disc)
  return [solid.center.y + (-b - root) / a, solid.center.y + (-b + root) / a]
}

const capsuleInterval = ({ a, b, radius }: CapsuleSegment, x: number, z: number): Interval | null => {
  const dx = b.x - a.x
  const dz = b.z - a.z
  const flat = dx * dx + dz * dz
  const reach = Math.max(radius, MIN_REACH)
  if (flat < 1e-6) {
    if (Math.hypot(x - a.x, z - a.z) > reach) return null
    return [Math.min(a.y, b.y) - radius, Math.max(a.y, b.y) + radius]
  }
  const t = clamp01(((x - a.x) * dx + (z - a.z) * dz) / flat)
  const distance = Math.hypot(x - (a.x + dx * t), z - (a.z + dz * t))
  if (distance > reach) return null
  const steepness = Math.sqrt(1 + (b.y - a.y) ** 2 / flat)
  const half = Math.min(radius * steepness, radius + Math.abs(b.y - a.y))
  const y = lerp(a.y, b.y, t)
  return [y - half, y + half]
}

interface Shape { readonly minX: number; readonly maxX: number; readonly minZ: number; readonly maxZ: number; readonly at: (x: number, z: number) => Interval | null }

const shapesOf = (solid: Solid): readonly Shape[] => {
  if (solid.kind === 'ellipsoid') {
    const r = Math.max(solid.radii.x, solid.radii.y, solid.radii.z) + ROCK_MARGIN
    const { x, z } = solid.center
    return [{ minX: x - r, maxX: x + r, minZ: z - r, maxZ: z + r, at: (px, pz) => ellipsoidInterval(solid, px, pz) }]
  }
  return solid.segments.map((s) => {
    const r = Math.max(s.radius, MIN_REACH)
    return {
      minX: Math.min(s.a.x, s.b.x) - r, maxX: Math.max(s.a.x, s.b.x) + r,
      minZ: Math.min(s.a.z, s.b.z) - r, maxZ: Math.max(s.a.z, s.b.z) + r,
      at: (px, pz) => capsuleInterval(s, px, pz),
    }
  })
}

/** Report which part of each water column every solid blocks, as heights above the bed. */
export const rasterizeSolids = (solids: readonly Solid[], grid: BedGrid, add: AddBlockage): void => {
  const { minX, minZ, cell, nx, nz, bed } = grid
  for (const solid of solids) for (const shape of shapesOf(solid)) {
    const i0 = Math.max(0, Math.floor((shape.minX - minX) / cell))
    const i1 = Math.min(nx - 1, Math.floor((shape.maxX - minX) / cell))
    const k0 = Math.max(0, Math.floor((shape.minZ - minZ) / cell))
    const k1 = Math.min(nz - 1, Math.floor((shape.maxZ - minZ) / cell))
    for (let i = i0; i <= i1; i++) for (let k = k0; k <= k1; k++) {
      let hits = 0
      let bottom = 0
      let top = 0
      for (const sx of SAMPLES) for (const sz of SAMPLES) {
        const interval = shape.at(minX + (i + sx) * cell, minZ + (k + sz) * cell)
        if (!interval) continue
        hits++
        bottom += interval[0]
        top += interval[1]
      }
      if (hits === 0) continue
      const ground = bed[i * nz + k]!
      const low = bottom / hits - ground
      const high = top / hits - ground
      if (high > 0) add(i, k, low < SETTLE_GAP ? 0 : low, high, (solid.solidity * hits) / (SAMPLES.length * SAMPLES.length))
    }
  }
}
