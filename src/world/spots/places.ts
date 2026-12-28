import type { Frame, Spot } from '../site'
import { zAt } from '../stream'

/**
 * Places built after the photos 3 to 11. Every one has axes of its own: b leads away from the stream,
 * a runs along it: downstream on the right bank, upstream on the left one.
 */
const onRight = (x: number, distance: number): Frame => ({ x, z: zAt(x, distance), yaw: 0 })
const onLeft = (x: number, distance: number): Frame => ({ x, z: zAt(x, -distance), yaw: Math.PI })

export const FRAMES = {
  /** Location 11: the path across the slope, above the undercut bank. */
  slope: onRight(-100, 8),
  /** Location 9: here a pale trunk lies across the stream. */
  bank: onRight(-88.5, 3),
  /** Location 10: where a side brook joins the stream. */
  brook: onLeft(-150, 4),
  /** Location 3: a shelter of sticks, an old beech, a sawn stump in bare sand. */
  clearing: onRight(161, 10),
  /** Location 7: a wide bowl behind a ridge. */
  bowl: onRight(279, 12.5),
  /** Locations 4 and 5: a pile of old poles, and a stump below a cap of moss. */
  pile: onRight(326, 7.2),
  /** Location 6: a hollow between mounds under old beeches. */
  hollow: onLeft(563, 11.5),
  /** Location 8: a fallen giant full of bracket fungi. */
  giant: onRight(591, 9.5),
} as const satisfies Readonly<Record<string, Frame>>

/** Corners of a line along the stream: x, and the distance from its middle. */
export type Corner = readonly [x: number, distance: number]

/** Upper edge of the undercut bank. At both ends it runs out into the slope. */
export const SCARP: readonly Corner[] = [[-95, 3], [-93.6, 3.7], [-92, 4.2], [-90, 4.5], [-88, 4.4], [-86, 4.1], [-84.6, 3.6], [-83, 3]]

const bend = (p0: number, p1: number, p2: number, p3: number, t: number): number =>
  p1 + 0.5 * t * (p2 - p0 + t * (2 * p0 - 5 * p1 + 4 * p2 - p3 + t * (3 * (p1 - p2) + p3 - p0)))

/** A smooth line through the corners, with `parts` points for every one of them. */
export const trace = (corners: readonly Corner[], parts: number): readonly Spot[] => smoothLine(corners, parts).map(([x, distance]) => [x, zAt(x, distance)])

/** The same for corners that are places in the world. */
export const smoothLine = (corners: readonly Spot[], parts: number): readonly Spot[] => {
  const at = (n: number): Spot => corners[Math.min(corners.length - 1, Math.max(0, n))]!
  return Array.from({ length: (corners.length - 1) * parts + 1 }, (_, i): Spot => {
    const [n, t] = [Math.floor(i / parts), (i % parts) / parts]
    const [a, b, c, d] = [at(n - 1), at(n), at(n + 1), at(n + 2)]
    return [bend(a[0], b[0], c[0], d[0], t), bend(a[1], b[1], c[1], d[1], t)]
  })
}
