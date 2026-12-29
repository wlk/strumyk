import { clamp01, lerp, softMax, softMin } from '../core/math'
import type { Shape } from './surfaceNets'

/**
 * What bodies are made of. Every shape tells how far a place is from its surface, negative inside, metres.
 * They are asked 100 000s of times: numbers only, no objects.
 */
export type Point = readonly [number, number, number]

/** Both shapes. Where they are closer to each other than `soft`, they melt into one. */
export const union = softMin
/** What lies in both shapes, with an edge as round as `soft`. */
export const cut = softMax

/** A limb with round ends whose thickness changes from one end to the other. */
export const limb = ([ax, ay, az]: Point, ra: number, [bx, by, bz]: Point, rb: number): Shape => {
  const [dx, dy, dz] = [bx - ax, by - ay, bz - az]
  const square = dx * dx + dy * dy + dz * dz
  return (x, y, z) => {
    const px = x - ax, py = y - ay, pz = z - az
    const t = clamp01((px * dx + py * dy + pz * dz) / square)
    const qx = px - dx * t, qy = py - dy * t, qz = pz - dz * t
    return Math.sqrt(qx * qx + qy * qy + qz * qz) - lerp(ra, rb, t)
  }
}

/** A ball that is stretched along the axes. Far from it the distance is only roughly right. */
export const egg = ([cx, cy, cz]: Point, [rx, ry, rz]: Point): Shape => {
  const [ix, iy, iz, least] = [1 / rx, 1 / ry, 1 / rz, Math.min(rx, ry, rz)]
  return (x, y, z) => {
    const px = (x - cx) * ix, py = (y - cy) * iy, pz = (z - cz) * iz
    const qx = px * ix, qy = py * iy, qz = pz * iz
    const slope = Math.sqrt(qx * qx + qy * qy + qz * qz)
    if (slope < 1e-9) return -least
    const far = Math.sqrt(px * px + py * py + pz * pz)
    return (far * (far - 1)) / slope
  }
}
