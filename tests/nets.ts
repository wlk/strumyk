import type * as THREE from 'three'
import { cross, dot, sub, vec3, type Vec3 } from '../src/core/math'

/** Something that is drawn, as numbers: three for each corner, and three corners for each triangle. */
export interface Net { readonly position: ArrayLike<number>; readonly normal: ArrayLike<number>; readonly index: ArrayLike<number> }

export const netOf = (geometry: THREE.BufferGeometry): Net =>
  ({ position: geometry.getAttribute('position').array, normal: geometry.getAttribute('normal').array, index: geometry.index!.array })

const placeIn = (values: ArrayLike<number>, n: number): Vec3 => vec3(values[n * 3]!, values[n * 3 + 1]!, values[n * 3 + 2]!)
export const cornersOf = ({ position }: Pick<Net, 'position'>): readonly Vec3[] => Array.from({ length: position.length / 3 }, (_, n) => placeIn(position, n))

/** Only the triangles with a corner that `keep` wants: looking for what a line meets is quicker among few of them. */
export const onlyNear = (net: Net, keep: (corner: Vec3) => boolean): Net => {
  const kept = cornersOf(net).map(keep)
  return { ...net, index: Array.from(net.index).filter((_, i, all) => { const first = i - (i % 3); return kept[all[first]!] || kept[all[first + 1]!] || kept[all[first + 2]!] }) }
}

/** Where a line meets a net, the closest place first. Counted in lengths of `way`; what lies behind `from` does not count. */
export const met = ({ position: p, index }: Net, from: Vec3, way: Vec3): readonly number[] => {
  const found: number[] = []
  for (let i = 0; i < index.length; i += 3) {
    const [a, b, c] = [index[i]! * 3, index[i + 1]! * 3, index[i + 2]! * 3]
    const ux = p[b]! - p[a]!, uy = p[b + 1]! - p[a + 1]!, uz = p[b + 2]! - p[a + 2]!
    const vx = p[c]! - p[a]!, vy = p[c + 1]! - p[a + 1]!, vz = p[c + 2]! - p[a + 2]!
    const ax = way.y * vz - way.z * vy, ay = way.z * vx - way.x * vz, az = way.x * vy - way.y * vx
    const det = ux * ax + uy * ay + uz * az
    if (Math.abs(det) < 1e-14) continue
    const ox = from.x - p[a]!, oy = from.y - p[a + 1]!, oz = from.z - p[a + 2]!
    const s = (ox * ax + oy * ay + oz * az) / det
    if (s < 0 || s > 1) continue
    const tx = oy * uz - oz * uy, ty = oz * ux - ox * uz, tz = ox * uy - oy * ux
    const t = (way.x * tx + way.y * ty + way.z * tz) / det
    if (t < 0 || s + t > 1) continue
    const far = (vx * tx + vy * ty + vz * tz) / det
    if (far > 0) found.push(far)
  }
  return found.sort((one, other) => one - other)
}
/** How far ahead of the middle of the neck the first thing is that somebody sees who looks this person in the face. */
export const front = (net: Net, x: number, y: number): number => 1 - (met(net, vec3(x, y, -1), vec3(0, 0, 1))[0] ?? Infinity)

/** Share of the triangles that turn their back to the outside. */
export const turnedAway = (net: Net): number => {
  const { index } = net
  let wrong = 0
  for (let i = 0; i < index.length; i += 3) {
    const [a, b, c] = [placeIn(net.position, index[i]!), placeIn(net.position, index[i + 1]!), placeIn(net.position, index[i + 2]!)]
    if (dot(cross(sub(b, a), sub(c, a)), placeIn(net.normal, index[i]!)) < -1e-12) wrong++
  }
  return wrong / (index.length / 3)
}

/** Places along the edges that only one triangle has: there the net ends. */
export const openEdges = (net: Net): readonly Vec3[] => {
  const { index } = net
  const seen = new Map<number, number>()
  for (let i = 0; i < index.length; i += 3) for (let n = 0; n < 3; n++) {
    const [a, b] = [index[i + n]!, index[i + ((n + 1) % 3)]!]
    const key = Math.min(a, b) * 1e6 + Math.max(a, b)
    seen.set(key, (seen.get(key) ?? 0) + 1)
  }
  return [...seen].filter(([, count]) => count === 1).map(([key]) => placeIn(net.position, key % 1e6))
}
