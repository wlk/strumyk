import { smoothLine } from '../../core/curve'
import { lerp, mean, smoothstep } from '../../core/math'
import type { Spot } from '../site'
import { createWay, type Nearest, type WayPoint } from './way'

/**
 * How feet have worn a path into the ground: half the width of its bare strip, and from where to where its level ground turns into the
 * slope, metres. It comes out of the untouched ground over the share `ends` of its length at both ends.
 */
export interface Tread { readonly half: number; readonly level: number; readonly slope: number; readonly ends: number }

/** The heights of a path over a ground. Feet wear down what sticks out: `smoothed` points on both sides are averaged. */
export const trodden = (line: readonly Spot[], groundAt: (x: number, z: number) => number, smoothed: number): readonly WayPoint[] => {
  const ground = line.map(([x, z]) => groundAt(x, z))
  return line.map(([x, z], n) => {
    const around = ground.slice(Math.max(0, n - smoothed), n + smoothed + 1)
    return { x, z, y: mean(around) }
  })
}

/** The ground with the path in it, which is cut into the slope on one side and filled up on the other. */
export const benched = ({ level, slope, ends }: Tread, nearest: Nearest | null, ground: number): number => {
  if (!nearest) return ground
  const { distance, y, along } = nearest
  const share = (1 - smoothstep(level, slope, distance)) * smoothstep(0, ends, along) * (1 - smoothstep(1 - ends, 1, along))
  return lerp(ground, y, share)
}

/** 1 where feet have worn the ground bare, 0 beside the path. `distance`: from its middle, metres. */
export const bareness = ({ half }: Tread, distance: number): number => 1 - smoothstep(half * 0.5, half * 1.7, distance)

/** Bare ground around a place where people stand: up to `bare` metres from it, and from `grown` on not any more. */
interface Trampled { readonly bare: number; readonly grown: number }
export const trampled = (distance: number, { bare, grown }: Trampled): number => 1 - smoothstep(bare, grown, distance)

const FAINT: Tread = { half: 0.42, level: 0, slope: 1, ends: 0 }
const POINTS_PER_CORNER = 6
/** A trail that only shows on the ground, which stays as high as it was: how bare the ground is at a place, 0..1. */
export const faintTrail = (corners: readonly Spot[]): ((x: number, z: number) => number) => {
  const way = createWay(smoothLine(corners, POINTS_PER_CORNER).map(([x, z]) => ({ x, z, y: 0 })), FAINT.slope)
  return (x, z) => bareness(FAINT, way(x, z)?.distance ?? Infinity)
}
