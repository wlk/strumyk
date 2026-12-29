import { lerp, smoothstep, total } from '../../core/math'
import type { Spot } from '../site'
import type { Nearest, WayPoint } from './way'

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
    return { x, z, y: total(around) / around.length }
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
