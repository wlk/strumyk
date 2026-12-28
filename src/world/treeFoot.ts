import { turnBetween } from '../core/math'

export interface Flare {
  /** How much it swells: 1 for a usual tree of the forest. */
  readonly much: number
  /** Direction of every main root, from +x toward +z, radians, and how thick it is, 0..1. */
  readonly ridges: readonly { readonly angle: number; readonly size: number }[]
}

/**
 * The foot of a trunk: it swells a little all around, and much more above its roots. High up each ridge fades into the trunk.
 * Heights in metres, for a trunk without and per metre of radius; `wide` in radians.
 */
const FOOT = { around: 0.3, aroundUp: [0.12, 0.5], ridge: 0.85, ridgeUp: [0.14, 1.3], wide: 0.36 } as const
export const swellAt = ({ much, ridges }: Flare, radius: number, rise: number, angle: number): number => {
  const up = Math.max(0, rise)
  const ridge = ridges.reduce((sum, { angle: of, size }) => sum + size * Math.exp(-((turnBetween(of, angle) / FOOT.wide) ** 2)), 0)
  const high = ([least, per]: readonly [number, number]): number => Math.exp(-up / (least + per * radius))
  return 1 + much ** 0.6 * (FOOT.around * high(FOOT.aroundUp) + FOOT.ridge * Math.min(1.1, ridge) * high(FOOT.ridgeUp))
}
