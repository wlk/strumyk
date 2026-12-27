import { clamp01, lerp, shareAlong } from '../../core/math'
import type { Spot } from '../site'

/** A point of a path or a brook. */
export interface WayPoint { readonly x: number; readonly z: number; readonly y: number }
export interface Area { readonly minX: number; readonly maxX: number; readonly minZ: number; readonly maxZ: number }

export const isIn = ({ minX, maxX, minZ, maxZ }: Area, x: number, z: number): boolean => x > minX && x < maxX && z > minZ && z < maxZ

/** The part of the world within `margin` of these places. */
export const areaAround = (places: readonly Spot[], margin: number): Area => {
  const [xs, zs] = [places.map(([x]) => x), places.map(([, z]) => z)]
  return { minX: Math.min(...xs) - margin, maxX: Math.max(...xs) + margin, minZ: Math.min(...zs) - margin, maxZ: Math.max(...zs) + margin }
}

/** `y` is the height of the way at its place closest to somebody, `along` goes from 0 at its beginning to 1 at its end. */
export interface Nearest { readonly distance: number; readonly y: number; readonly along: number }
/** What is closest to x, z, or null where the way is further off than its reach. */
export type Way = (x: number, z: number) => Nearest | null

/** Stretches of a way are looked up in squares of this size, metres: heights are asked for many thousand times. */
const CELL = 1
/** On the inner side of a bend two stretches are equally near, and the nearest changes from one to the other. Both count as long as their distances differ by less than this, or the ground would have a step there, metres. */
const BLEND = 0.3

const distanceTo = (a: WayPoint, b: WayPoint, x: number, z: number): number => {
  const t = shareAlong(a.x, a.z, b.x, b.z, x, z)
  return Math.hypot(x - lerp(a.x, b.x, t), z - lerp(a.z, b.z, t))
}

export const createWay = (points: readonly WayPoint[], reach: number): Way => {
  const area = areaAround(points.map(({ x, z }): Spot => [x, z]), reach)
  const [columns, rows] = [Math.ceil((area.maxX - area.minX) / CELL), Math.ceil((area.maxZ - area.minZ) / CELL)]
  // The numbers of the stretches that can matter somewhere in each square.
  const near = Array.from({ length: columns * rows }, (_, c) => {
    const [x, z] = [area.minX + (Math.floor(c / rows) + 0.5) * CELL, area.minZ + (c % rows + 0.5) * CELL]
    return points.slice(1).map((__, n) => n).filter((n) => distanceTo(points[n]!, points[n + 1]!, x, z) < reach + BLEND + CELL * Math.SQRT1_2)
  })
  const find = (x: number, z: number): Nearest | null => {
    const own = near[Math.floor((x - area.minX) / CELL) * rows + Math.floor((z - area.minZ) / CELL)]!
    let distance = Infinity
    for (const n of own) distance = Math.min(distance, distanceTo(points[n]!, points[n + 1]!, x, z))
    if (distance > reach) return null
    let sum = 0, y = 0, along = 0
    for (const n of own) {
      const [a, b] = [points[n]!, points[n + 1]!]
      const weight = clamp01(1 - (distanceTo(a, b, x, z) - distance) / BLEND) ** 2
      if (weight === 0) continue
      const t = shareAlong(a.x, a.z, b.x, b.z, x, z)
      sum += weight
      y += weight * lerp(a.y, b.y, t)
      along += weight * (n + t)
    }
    return { distance, y: y / sum, along: along / sum / (points.length - 1) }
  }
  // Height, sand and plants ask for the same place one after the other.
  let last: { readonly x: number; readonly z: number; readonly found: Nearest | null } = { x: NaN, z: NaN, found: null }
  return (x, z) => {
    if (!isIn(area, x, z)) return null
    if (x !== last.x || z !== last.z) last = { x, z, found: find(x, z) }
    return last.found
  }
}
